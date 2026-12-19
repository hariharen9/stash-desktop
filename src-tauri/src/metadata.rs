use crate::db;
use crate::state::AppState;
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;
use std::io::Read;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use url::Url;

pub struct Metadata {
    pub title: String,
    pub description: Option<String>,
    pub site_name: String,
    pub thumbnail_url: Option<String>,
    pub favicon_url: Option<String>,
}

fn decode_html_entities(input: &str) -> String {
    let mut out = input.to_string();
    out = out
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">");
    out = out
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'");
    static NUMERIC_ENTITY_RE: OnceLock<Regex> = OnceLock::new();
    let re = NUMERIC_ENTITY_RE.get_or_init(|| Regex::new(r"&#(\d+);").unwrap());
    out = re
        .replace_all(&out, |caps: &regex::Captures| {
            caps.get(1)
                .and_then(|m| m.as_str().parse::<u32>().ok())
                .and_then(char::from_u32)
                .map(|c| c.to_string())
                .unwrap_or_default()
        })
        .to_string();
    out.trim().to_string()
}

fn get_html_attr(tag: &str, attr_name: &str) -> Option<String> {
    static ATTR_CACHE: OnceLock<Mutex<HashMap<String, Option<Regex>>>> = OnceLock::new();
    let key = attr_name.to_lowercase();
    let re = {
        let mut cache = ATTR_CACHE
            .get_or_init(|| Mutex::new(HashMap::new()))
            .lock()
            .unwrap();
        cache
            .entry(key)
            .or_insert_with(|| {
                let pattern = format!(
                    r#"(?i)(?:^|\s){}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))"#,
                    regex::escape(attr_name)
                );
                Regex::new(&pattern).ok()
            })
            .clone()?
    };
    let caps = re.captures(tag)?;
    let raw = caps
        .get(1)
        .or_else(|| caps.get(2))
        .or_else(|| caps.get(3))?
        .as_str();
    let clean = raw.trim_end_matches('/');
    if clean.is_empty() {
        None
    } else {
        Some(decode_html_entities(clean))
    }
}

fn extract_meta(html: &str, attr_name: &str, attr_value: &str) -> Option<String> {
    static META_RE: OnceLock<Regex> = OnceLock::new();
    let re = META_RE.get_or_init(|| Regex::new(r"(?i)<meta\b[^>]*>").unwrap());
    let target = attr_value.to_lowercase();
    for m in re.find_iter(html) {
        let tag = m.as_str();
        if let Some(val) = get_html_attr(tag, attr_name) {
            if val.to_lowercase() == target {
                if let Some(content) = get_html_attr(tag, "content") {
                    if !content.is_empty() {
                        return Some(content);
                    }
                }
            }
        }
    }
    None
}

fn extract_title_tag(html: &str) -> Option<String> {
    static TITLE_RE: OnceLock<Regex> = OnceLock::new();
    let re = TITLE_RE.get_or_init(|| Regex::new(r"(?is)<title[^>]*>([\s\S]*?)</title>").unwrap());
    let caps = re.captures(html)?;
    let raw = caps.get(1)?.as_str();
    let cleaned = decode_html_entities(&raw.split_whitespace().collect::<Vec<_>>().join(" "));
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn extract_icon_href(html: &str) -> Option<String> {
    static LINK_RE: OnceLock<Regex> = OnceLock::new();
    let re = LINK_RE.get_or_init(|| Regex::new(r"(?i)<link\b[^>]*>").unwrap());
    for m in re.find_iter(html) {
        let tag = m.as_str();
        let rel = get_html_attr(tag, "rel").unwrap_or_default().to_lowercase();
        if rel.contains("icon") {
            if let Some(href) = get_html_attr(tag, "href") {
                if !href.is_empty() {
                    return Some(href);
                }
            }
        }
    }
    None
}

fn resolve_maybe_url(raw: Option<&str>, base_url: &str) -> Option<String> {
    let raw = raw?.trim();
    if raw.is_empty() {
        return None;
    }
    let base = Url::parse(base_url).ok()?;
    base.join(raw).ok().map(|u| u.to_string())
}

fn hostname_of(raw_url: &str) -> String {
    Url::parse(raw_url)
        .ok()
        .and_then(|u| {
            u.host_str()
                .map(|h| h.trim_start_matches("www.").to_lowercase())
        })
        .unwrap_or_else(|| raw_url.to_string())
}

fn format_compact_count(n: f64) -> String {
    if n >= 1_000_000.0 {
        format!("{:.1}m", n / 1_000_000.0)
    } else if n >= 1_000.0 {
        format!("{:.1}k", n / 1_000.0)
    } else {
        format!("{}", n as i64)
    }
}

fn is_blocked_title(title: &str) -> bool {
    let t = title.trim().to_lowercase();
    [
        "just a moment",
        "access denied",
        "attention required",
        "403 forbidden",
        "404 not found",
        "robot or human",
        "captcha",
        "verify you are human",
    ]
    .iter()
    .any(|p| t.starts_with(p))
}

fn slug_fallback_title(raw_url: &str) -> Option<String> {
    let u = Url::parse(raw_url).ok()?;
    let segments: Vec<&str> = u
        .path_segments()
        .map(|s| s.filter(|p| !p.is_empty()).collect())
        .unwrap_or_default();
    let best = segments
        .into_iter()
        .filter(|p| {
            !matches!(
                p.to_lowercase().as_str(),
                "property"
                    | "propertydetail"
                    | "pdp"
                    | "spid"
                    | "details"
                    | "rent"
                    | "buy"
                    | "sale"
            )
        })
        .max_by_key(|p| p.len())?;
    if best.len() < 6 {
        return None;
    }
    let decoded = best.replace("%20", " ").replace('+', " ");
    let cleaned = decoded
        .replace(['-', '_'], " ")
        .replace("bedroom apartment flat", "Apartment");
    let words: Vec<&str> = cleaned.split_whitespace().collect();
    if words.is_empty() {
        return None;
    }
    let upper = [
        "bhk", "rk", "ac", "pg", "it", "api", "ui", "ux", "ai", "ml", "js", "ts", "css", "html",
        "sql", "pdf",
    ];
    let lower = [
        "for", "in", "on", "at", "to", "of", "and", "or", "with", "near", "by", "from",
    ];
    let formatted: Vec<String> = words
        .iter()
        .enumerate()
        .map(|(i, w)| {
            let lw = w.to_lowercase();
            if upper.contains(&lw.as_str()) {
                lw.to_uppercase()
            } else if i > 0 && lower.contains(&lw.as_str()) {
                lw
            } else if lw.chars().all(|c| c.is_ascii_digit()) {
                lw
            } else {
                let mut chars = lw.chars();
                match chars.next() {
                    Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                    None => String::new(),
                }
            }
        })
        .collect();
    let out = formatted.join(" ");
    if out.len() >= 4 {
        Some(out)
    } else {
        None
    }
}

fn extract_youtube_id(raw_url: &str) -> Option<String> {
    let u = Url::parse(raw_url).ok()?;
    let host = u
        .host_str()?
        .trim_start_matches("www.")
        .trim_start_matches("m.")
        .trim_start_matches("music.")
        .to_lowercase();
    let valid = |s: &str| {
        s.len() == 11
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    if host == "youtu.be" {
        let id = u.path_segments()?.next()?;
        return valid(id).then(|| id.to_string());
    }
    if host == "youtube.com" || host == "youtube-nocookie.com" {
        if let Some(v) = u.query_pairs().find(|(k, _)| k == "v").map(|(_, v)| v) {
            if valid(&v) {
                return Some(v.to_string());
            }
        }
        let parts: Vec<&str> = u.path_segments()?.filter(|p| !p.is_empty()).collect();
        if parts.len() >= 2 && matches!(parts[0], "shorts" | "live" | "embed") && valid(parts[1]) {
            return Some(parts[1].to_string());
        }
    }
    None
}

fn http_get(
    agent: &ureq::Agent,
    url: &str,
    headers: &[(&str, &str)],
    max_bytes: usize,
) -> Option<(String, String, String)> {
    let mut req = agent.get(url);
    for (k, v) in headers {
        req = req.set(k, v);
    }
    let resp = req.call().ok()?;
    let final_url = resp.get_url().to_string();
    let content_type = resp.header("content-type").unwrap_or("").to_string();
    let mut reader = resp.into_reader().take(max_bytes as u64);
    let mut buf = Vec::new();
    reader.read_to_end(&mut buf).ok()?;
    Some((
        String::from_utf8_lossy(&buf).to_string(),
        final_url,
        content_type,
    ))
}

fn http_json(agent: &ureq::Agent, url: &str, headers: &[(&str, &str)]) -> Option<Value> {
    let (body, _, _) = http_get(agent, url, headers, 512 * 1024)?;
    serde_json::from_str(&body).ok()
}

fn fetch_specialized(agent: &ureq::Agent, raw_url: &str) -> Option<Metadata> {
    let yt_id = extract_youtube_id(raw_url);
    if let Some(id) = yt_id {
        let mut out = Metadata {
            title: "YouTube Video".into(),
            description: None,
            site_name: "YouTube".into(),
            thumbnail_url: Some(format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg")),
            favicon_url: Some("https://www.youtube.com/favicon.ico".into()),
        };
        let oembed_url = format!(
            "https://www.youtube.com/oembed?url={}&format=json",
            urlencoding::encode(&format!("https://www.youtube.com/watch?v={id}"))
        );
        if let Some(d) = http_json(agent, &oembed_url, &[]) {
            if let Some(t) = d.get("title").and_then(|v| v.as_str()) {
                out.title = t.to_string();
            }
            if let Some(a) = d.get("author_name").and_then(|v| v.as_str()) {
                out.description = Some(format!("Channel: {a}"));
            }
            if let Some(t) = d.get("thumbnail_url").and_then(|v| v.as_str()) {
                out.thumbnail_url = Some(t.to_string());
            }
        }
        return Some(out);
    }

    let u = Url::parse(raw_url).ok()?;
    let host = u.host_str()?.trim_start_matches("www.").to_lowercase();
    let parts: Vec<String> = u
        .path_segments()
        .map(|s| s.filter(|p| !p.is_empty()).map(|p| p.to_string()).collect())
        .unwrap_or_default();

    // GitHub repo
    if host == "github.com" && parts.len() == 2 {
        let (owner, repo) = (&parts[0], &parts[1]);
        let api = format!("https://api.github.com/repos/{owner}/{repo}");
        if let Some(d) = http_json(
            agent,
            &api,
            &[
                ("User-Agent", "StashDesktop/1.0"),
                ("Accept", "application/vnd.github+json"),
            ],
        ) {
            let full_name = d
                .get("full_name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("{owner}/{repo}"));
            let stars = d.get("stargazers_count").and_then(|v| v.as_f64());
            let language = d.get("language").and_then(|v| v.as_str());
            let license = d
                .get("license")
                .and_then(|l| l.get("spdx_id"))
                .and_then(|v| v.as_str())
                .filter(|l| *l != "NOASSERTION");
            let mut stats: Vec<String> = Vec::new();
            if let Some(s) = stars {
                stats.push(format!("★ {}", format_compact_count(s)));
            }
            if let Some(l) = language {
                stats.push(l.to_string());
            }
            if let Some(l) = license {
                stats.push(l.to_string());
            }
            let desc = d.get("description").and_then(|v| v.as_str());
            let combined = [stats.join(" · "), desc.unwrap_or("").to_string()]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" — ");
            return Some(Metadata {
                title: full_name,
                description: if combined.is_empty() {
                    None
                } else {
                    Some(combined)
                },
                site_name: "github.com".into(),
                thumbnail_url: Some(format!(
                    "https://opengraph.githubassets.com/1/{owner}/{repo}"
                )),
                favicon_url: Some("https://github.com/favicon.ico".into()),
            });
        }
    }

    // X / Twitter post via fxtwitter
    if (host == "x.com" || host == "twitter.com")
        && parts.len() >= 3
        && parts[1] == "status"
        && parts[2].chars().all(|c| c.is_ascii_digit())
    {
        let api = format!("https://api.fxtwitter.com/{}/status/{}", parts[0], parts[2]);
        if let Some(d) = http_json(agent, &api, &[("User-Agent", "StashDesktop/1.0")]) {
            if let Some(tweet) = d.get("tweet") {
                let author_name = tweet
                    .get("author")
                    .and_then(|a| a.get("name"))
                    .and_then(|v| v.as_str());
                let screen = tweet
                    .get("author")
                    .and_then(|a| a.get("screen_name"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(&parts[0]);
                let title = match author_name {
                    Some(name) => format!("{name} (@{screen})"),
                    None => format!("@{screen}"),
                };
                let description = tweet
                    .get("text")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let thumb = tweet
                    .get("media")
                    .and_then(|m| m.get("photos"))
                    .and_then(|p| p.get(0))
                    .and_then(|p| p.get("url"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                return Some(Metadata {
                    title,
                    description,
                    site_name: "x.com".into(),
                    thumbnail_url: thumb,
                    favicon_url: Some("https://x.com/favicon.ico".into()),
                });
            }
        }
    }

    // npm package
    if host == "npmjs.com"
        && parts.first().map(|s| s.as_str()) == Some("package")
        && parts.len() >= 2
    {
        let pkg = if parts[1].starts_with('@') && parts.len() >= 3 {
            format!("{}/{}", parts[1], parts[2])
        } else {
            parts[1].clone()
        };
        let api = format!(
            "https://registry.npmjs.org/{}/latest",
            pkg.replace('/', "%2F")
        );
        if let Some(d) = http_json(agent, &api, &[]) {
            let name = d.get("name").and_then(|v| v.as_str()).unwrap_or(&pkg);
            let version = d.get("version").and_then(|v| v.as_str());
            let license = d.get("license").and_then(|v| v.as_str());
            let desc = d.get("description").and_then(|v| v.as_str());
            let meta = [
                version.map(|v| format!("v{v}")),
                license.map(|l| l.to_string()),
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" · ");
            let combined = [meta, desc.unwrap_or("").to_string()]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" — ");
            return Some(Metadata {
                title: name.to_string(),
                description: if combined.is_empty() {
                    None
                } else {
                    Some(combined)
                },
                site_name: "npmjs.com".into(),
                thumbnail_url: None,
                favicon_url: Some(
                    "https://static-production.npmjs.com/b0f1a8318363185cc2ea6a40ac23eeb2.png"
                        .into(),
                ),
            });
        }
    }

    // PyPI package
    if host == "pypi.org"
        && parts.first().map(|s| s.as_str()) == Some("project")
        && parts.len() >= 2
    {
        let pkg = &parts[1];
        let api = format!("https://pypi.org/pypi/{pkg}/json");
        if let Some(d) = http_json(agent, &api, &[]) {
            if let Some(info) = d.get("info") {
                let name = info.get("name").and_then(|v| v.as_str()).unwrap_or(pkg);
                let version = info.get("version").and_then(|v| v.as_str());
                let license = info.get("license").and_then(|v| v.as_str());
                let summary = info.get("summary").and_then(|v| v.as_str());
                let meta = [
                    version.map(|v| format!("v{v}")),
                    license.map(|l| l.chars().take(24).collect::<String>()),
                ]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" · ");
                let combined = [meta, summary.unwrap_or("").to_string()]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" — ");
                return Some(Metadata {
                    title: name.to_string(),
                    description: if combined.is_empty() {
                        None
                    } else {
                        Some(combined)
                    },
                    site_name: "pypi.org".into(),
                    thumbnail_url: None,
                    favicon_url: Some("https://pypi.org/static/images/favicon.35549fe8.ico".into()),
                });
            }
        }
    }

    // Hacker News item
    if host == "news.ycombinator.com" && parts.first().map(|s| s.as_str()) == Some("item") {
        if let Some(id) = u.query_pairs().find(|(k, _)| k == "id").map(|(_, v)| v) {
            if id.chars().all(|c| c.is_ascii_digit()) {
                let api = format!("https://hacker-news.firebaseio.com/v0/item/{id}.json");
                if let Some(d) = http_json(agent, &api, &[]) {
                    if let Some(title) = d.get("title").and_then(|v| v.as_str()) {
                        let score = d.get("score").and_then(|v| v.as_i64());
                        let descendants = d.get("descendants").and_then(|v| v.as_i64());
                        let by = d.get("by").and_then(|v| v.as_str());
                        let mut stats = Vec::new();
                        if let Some(s) = score {
                            stats.push(format!("▲ {s}"));
                        }
                        if let Some(c) = descendants {
                            stats.push(format!("{c} comments"));
                        }
                        if let Some(b) = by {
                            stats.push(format!("by {b}"));
                        }
                        return Some(Metadata {
                            title: title.to_string(),
                            description: if stats.is_empty() {
                                None
                            } else {
                                Some(stats.join(" · "))
                            },
                            site_name: "news.ycombinator.com".into(),
                            thumbnail_url: None,
                            favicon_url: Some("https://news.ycombinator.com/favicon.ico".into()),
                        });
                    }
                }
            }
        }
    }

    // Stack Overflow question
    if host == "stackoverflow.com"
        && parts.first().map(|s| s.as_str()) == Some("questions")
        && parts.len() >= 2
        && parts[1].chars().all(|c| c.is_ascii_digit())
    {
        let api = format!(
            "https://api.stackexchange.com/2.3/questions/{}?site=stackoverflow",
            parts[1]
        );
        if let Some(d) = http_json(agent, &api, &[]) {
            if let Some(q) = d.get("items").and_then(|i| i.get(0)) {
                if let Some(title) = q.get("title").and_then(|v| v.as_str()) {
                    let score = q.get("score").and_then(|v| v.as_i64());
                    let answers = q.get("answer_count").and_then(|v| v.as_i64());
                    let answered = q
                        .get("is_answered")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let tags = q
                        .get("tags")
                        .and_then(|t| t.as_array())
                        .map(|arr| {
                            arr.iter()
                                .take(3)
                                .filter_map(|t| t.as_str())
                                .map(|t| format!("#{t}"))
                                .collect::<Vec<_>>()
                                .join(" ")
                        })
                        .unwrap_or_default();
                    let mut stats = Vec::new();
                    if let Some(s) = score {
                        stats.push(format!("▲ {s}"));
                    }
                    if let Some(a) = answers {
                        stats.push(format!("{}{a} answers", if answered { "✓ " } else { "" }));
                    }
                    if !tags.is_empty() {
                        stats.push(tags);
                    }
                    return Some(Metadata {
                        title: decode_html_entities(title),
                        description: if stats.is_empty() {
                            None
                        } else {
                            Some(stats.join(" · "))
                        },
                        site_name: "stackoverflow.com".into(),
                        thumbnail_url: None,
                        favicon_url: Some(
                            "https://cdn.sstatic.net/Sites/stackoverflow/Img/favicon.ico".into(),
                        ),
                    });
                }
            }
        }
    }

    // Spotify oEmbed
    if host == "open.spotify.com"
        && parts.len() >= 2
        && matches!(
            parts[0].as_str(),
            "track" | "album" | "playlist" | "episode" | "show"
        )
    {
        let api = format!(
            "https://open.spotify.com/oembed?url={}",
            urlencoding::encode(raw_url)
        );
        if let Some(d) = http_json(agent, &api, &[]) {
            let title = d.get("title").and_then(|v| v.as_str()).unwrap_or("Spotify");
            let thumb = d
                .get("thumbnail_url")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let kind_label = {
                let mut c = parts[0].chars();
                match c.next() {
                    Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
                    None => String::new(),
                }
            };
            return Some(Metadata {
                title: title.to_string(),
                description: Some(format!("{kind_label} on Spotify")),
                site_name: "open.spotify.com".into(),
                thumbnail_url: thumb,
                favicon_url: Some("https://open.spotify.com/favicon.ico".into()),
            });
        }
    }

    // Vimeo oEmbed
    if host == "vimeo.com" && !parts.is_empty() && parts[0].chars().all(|c| c.is_ascii_digit()) {
        let api = format!(
            "https://vimeo.com/api/oembed.json?url={}",
            urlencoding::encode(raw_url)
        );
        if let Some(d) = http_json(agent, &api, &[]) {
            let title = d
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Vimeo Video");
            let author = d.get("author_name").and_then(|v| v.as_str());
            let thumb = d
                .get("thumbnail_url")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            return Some(Metadata {
                title: title.to_string(),
                description: author.map(|a| format!("By {a}")),
                site_name: "vimeo.com".into(),
                thumbnail_url: thumb,
                favicon_url: Some("https://vimeo.com/favicon.ico".into()),
            });
        }
    }

    // Wikipedia summary
    if let Some(wiki_host) = host.strip_suffix(".wikipedia.org") {
        if parts.first().map(|s| s.as_str()) == Some("wiki") && parts.len() >= 2 {
            let page_title = parts[1..].join("/");
            let api =
                format!("https://{wiki_host}.wikipedia.org/api/rest_v1/page/summary/{page_title}");
            if let Some(d) = http_json(agent, &api, &[("User-Agent", "StashDesktop/1.0")]) {
                let title = d
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| page_title.replace('_', " "));
                let extract = d
                    .get("extract")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let thumb = d
                    .get("thumbnail")
                    .and_then(|t| t.get("source"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                return Some(Metadata {
                    title,
                    description: extract,
                    site_name: host.clone(),
                    thumbnail_url: thumb,
                    favicon_url: Some(format!("https://{host}/favicon.ico")),
                });
            }
        }
    }

    // Reddit
    if host == "reddit.com" || host == "old.reddit.com" {
        let favicon =
            Some("https://www.redditstatic.com/desktop2x/img/favicon/favicon-32x32.png".into());
        if parts.first().map(|s| s.as_str()) == Some("r") && parts.len() >= 2 {
            let sub = format!("r/{}", parts[1]);
            if parts.get(2).map(|s| s.as_str()) == Some("comments") && parts.len() >= 4 {
                let api = format!(
                    "https://www.reddit.com/oembed?url={}",
                    urlencoding::encode(raw_url)
                );
                if let Some(d) = http_json(agent, &api, &[]) {
                    if let Some(title) = d.get("title").and_then(|v| v.as_str()) {
                        let author = d.get("author_name").and_then(|v| v.as_str());
                        return Some(Metadata {
                            title: title.to_string(),
                            description: author.map(|a| format!("{sub} · u/{a}")),
                            site_name: "reddit.com".into(),
                            thumbnail_url: None,
                            favicon_url: favicon,
                        });
                    }
                }
                let slug = parts
                    .get(4)
                    .map(|s| s.replace(['-', '_'], " "))
                    .unwrap_or_else(|| "Post".into());
                return Some(Metadata {
                    title: format!("{sub}: {slug}"),
                    description: Some("Discussion on Reddit".into()),
                    site_name: "reddit.com".into(),
                    thumbnail_url: None,
                    favicon_url: favicon,
                });
            }
            let sort = parts.get(2).map(|s| format!(" ({s})")).unwrap_or_default();
            return Some(Metadata {
                title: format!("{sub}{sort}"),
                description: Some("Subreddit on Reddit".into()),
                site_name: "reddit.com".into(),
                thumbnail_url: None,
                favicon_url: favicon,
            });
        }
        return Some(Metadata {
            title: "Reddit".into(),
            description: None,
            site_name: "reddit.com".into(),
            thumbnail_url: None,
            favicon_url: favicon,
        });
    }

    // Direct image URL
    let lower_path = u.path().to_lowercase();
    if [".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]
        .iter()
        .any(|ext| lower_path.ends_with(ext))
    {
        let file_name = parts.last().cloned().unwrap_or_else(|| host.clone());
        return Some(Metadata {
            title: decode_html_entities(&file_name),
            description: None,
            site_name: host,
            thumbnail_url: Some(raw_url.to_string()),
            favicon_url: None,
        });
    }

    // PDF document
    if lower_path.ends_with(".pdf") {
        let raw_name = parts
            .last()
            .cloned()
            .unwrap_or_else(|| "Document.pdf".into());
        let clean_name = raw_name.replace(['-', '_'], " ");
        return Some(Metadata {
            title: decode_html_entities(&clean_name),
            description: Some("PDF document".into()),
            site_name: host.clone(),
            thumbnail_url: None,
            favicon_url: Some(format!("https://{host}/favicon.ico")),
        });
    }

    None
}

pub fn fetch_metadata(raw_url: &str) -> Metadata {
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(5))
        .build();
    let fallback_site = hostname_of(raw_url);

    if let Some(meta) = fetch_specialized(&agent, raw_url) {
        return meta;
    }

    let mut title = fallback_site.clone();
    let mut description: Option<String> = None;
    let mut site_name = fallback_site.clone();
    let mut thumbnail_url: Option<String> = None;
    let mut favicon_url: Option<String> = None;

    if let Ok(parsed) = Url::parse(raw_url) {
        if parsed.scheme() == "http" || parsed.scheme() == "https" {
            if let Some((body, final_url, content_type)) = http_get(
                &agent,
                raw_url,
                &[
                    (
                        "User-Agent",
                        "Mozilla/5.0 (compatible; StashDesktop/1.0; +https://github.com/stash)",
                    ),
                    ("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8"),
                ],
                262_144,
            ) {
                if content_type.contains("text/html") || content_type.contains("xhtml") {
                    let og_title = extract_meta(&body, "property", "og:title");
                    let tw_title = extract_meta(&body, "name", "twitter:title");
                    let doc_title = extract_title_tag(&body);
                    let raw_title = og_title.or(tw_title).or(doc_title);
                    title = match raw_title {
                        Some(t) if !is_blocked_title(&t) => t,
                        _ => slug_fallback_title(raw_url).unwrap_or_else(|| fallback_site.clone()),
                    };
                    description = extract_meta(&body, "property", "og:description")
                        .or_else(|| extract_meta(&body, "name", "twitter:description"))
                        .or_else(|| extract_meta(&body, "name", "description"));
                    site_name = extract_meta(&body, "property", "og:site_name")
                        .unwrap_or_else(|| fallback_site.clone());
                    let raw_img = extract_meta(&body, "property", "og:image")
                        .or_else(|| extract_meta(&body, "property", "og:image:url"))
                        .or_else(|| extract_meta(&body, "name", "twitter:image"))
                        .or_else(|| extract_meta(&body, "name", "twitter:image:src"));
                    thumbnail_url = resolve_maybe_url(raw_img.as_deref(), &final_url);
                    let raw_icon = extract_icon_href(&body);
                    favicon_url = resolve_maybe_url(raw_icon.as_deref(), &final_url)
                        .or_else(|| resolve_maybe_url(Some("/favicon.ico"), &final_url));
                }
            }
        }
    }

    if title == fallback_site {
        title = slug_fallback_title(raw_url).unwrap_or_else(|| fallback_site.clone());
    }
    if favicon_url.is_none() && fallback_site.contains('.') {
        favicon_url = Some(format!(
            "https://www.google.com/s2/favicons?domain={}&sz=64",
            urlencoding::encode(&fallback_site)
        ));
    }

    Metadata {
        title,
        description,
        site_name,
        thumbnail_url,
        favicon_url,
    }
}

/// Fetch metadata in the background and apply it to a stored clip.
pub fn spawn_enrich(app: AppHandle, item_id: String, url: String) {
    std::thread::spawn(move || {
        let meta = fetch_metadata(&url);
        let state = app.state::<AppState>();
        let result = {
            let conn = state.db.lock().unwrap();
            db::apply_metadata(
                &conn,
                &item_id,
                Some(meta.title),
                meta.description,
                Some(meta.site_name),
                meta.thumbnail_url,
                meta.favicon_url,
            )
        };
        if result.is_ok() {
            let _ = app.emit("clips-changed", ());
        }
    });
}

// Tiny percent-encoder for query parameters (avoids another dependency).
mod urlencoding {
    pub fn encode(input: &str) -> String {
        let mut out = String::new();
        for b in input.bytes() {
            match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                    out.push(b as char)
                }
                _ => out.push_str(&format!("%{:02X}", b)),
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_html_metadata() {
        let html = r#"<html><head>
            <title>Fallback &amp; Title</title>
            <meta property="og:title" content="OG &quot;Title&quot;">
            <meta property="og:description" content="A description">
            <meta property="og:site_name" content="Example">
            <meta property="og:image" content="/img/hero.png">
            <link rel="shortcut icon" href="/favicon.ico">
        </head></html>"#;
        assert_eq!(
            extract_meta(html, "property", "og:title").as_deref(),
            Some("OG \"Title\"")
        );
        assert_eq!(
            extract_meta(html, "property", "og:description").as_deref(),
            Some("A description")
        );
        assert_eq!(extract_title_tag(html).as_deref(), Some("Fallback & Title"));
        assert_eq!(extract_icon_href(html).as_deref(), Some("/favicon.ico"));
        assert_eq!(
            resolve_maybe_url(Some("/img/hero.png"), "https://example.com/a/b").as_deref(),
            Some("https://example.com/img/hero.png")
        );
    }

    #[test]
    fn parses_urls_and_fallbacks() {
        assert_eq!(
            extract_youtube_id("https://www.youtube.com/watch?v=Tn6-PIqc4UM&t=42").as_deref(),
            Some("Tn6-PIqc4UM")
        );
        assert_eq!(
            extract_youtube_id("https://youtu.be/Tn6-PIqc4UM").as_deref(),
            Some("Tn6-PIqc4UM")
        );
        assert_eq!(hostname_of("https://www.example.com/a/b"), "example.com");
        assert_eq!(
            slug_fallback_title("https://example.com/my-great-article").as_deref(),
            Some("My Great Article")
        );
        assert!(is_blocked_title("Just a moment..."));
        assert!(!is_blocked_title("A normal title"));
        assert_eq!(decode_html_entities("A &amp; B &#39;C&#39;"), "A & B 'C'");
    }
}
