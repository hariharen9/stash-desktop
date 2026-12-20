use crate::db::{self, SeedClip};
use crate::state::AppState;
use crate::watcher;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::{Rgba, RgbaImage};
use std::path::Path;
use tauri::{AppHandle, Emitter};

fn svg_url(svg: &str) -> String {
    format!(
        "data:image/svg+xml;base64,{}",
        STANDARD.encode(svg.as_bytes())
    )
}

fn cover_svg(title: &str, subtitle: &str, bg: &str, accent: &str) -> String {
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420">
  <rect width="800" height="420" fill="{bg}"/>
  <circle cx="670" cy="105" r="62" fill="{accent}" stroke="#161616" stroke-width="9"/>
  <path d="M0 420 L190 230 L350 340 L500 215 L800 420 Z" fill="#fffdf6" stroke="#161616" stroke-width="9" stroke-linejoin="round"/>
  <rect x="34" y="34" width="430" height="54" rx="12" fill="#fffdf6" stroke="#161616" stroke-width="5"/>
  <text x="54" y="69" font-family="system-ui, sans-serif" font-weight="800" font-size="21" fill="#161616">{title}</text>
  <rect x="34" y="108" width="330" height="36" rx="9" fill="#161616" opacity="0.85"/>
  <text x="50" y="132" font-family="system-ui, sans-serif" font-weight="700" font-size="15" fill="#fffdf6">{subtitle}</text>
</svg>"##
    );
    svg_url(&svg)
}

fn favicon_svg(letter: &str, bg: &str) -> String {
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="{bg}"/>
  <rect x="4" y="4" width="56" height="56" rx="11" fill="none" stroke="#161616" stroke-width="5"/>
  <text x="32" y="43" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="32" fill="#161616">{letter}</text>
</svg>"##
    );
    svg_url(&svg)
}

fn fill_rect(img: &mut RgbaImage, x0: u32, y0: u32, x1: u32, y1: u32, color: [u8; 4]) {
    let (w, h) = img.dimensions();
    for y in y0.min(h)..y1.min(h) {
        for x in x0.min(w)..x1.min(w) {
            img.put_pixel(x, y, Rgba(color));
        }
    }
}

fn moodboard_image() -> RgbaImage {
    let (w, h) = (800u32, 480u32);
    let mut img = RgbaImage::new(w, h);
    for y in 0..h {
        let t = y as f32 / h as f32;
        let r = (116.0 + (165.0 - 116.0) * t) as u8;
        let g = (192.0 + (216.0 - 192.0) * t) as u8;
        let b = (252.0 + (255.0 - 252.0) * t) as u8;
        for x in 0..w {
            img.put_pixel(x, y, Rgba([r, g, b, 255]));
        }
    }
    // Sun
    let (cx, cy, rad) = (610.0f32, 140.0f32, 76.0f32);
    for y in 0..h {
        for x in 0..w {
            let d = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
            if d < rad {
                let color = if d > rad - 10.0 {
                    [22, 22, 22, 255]
                } else {
                    [255, 217, 61, 255]
                };
                img.put_pixel(x, y, Rgba(color));
            }
        }
    }
    // Hills
    for x in 0..w {
        let xf = x as f32;
        let hill1 = 210.0 + ((xf - 230.0).abs() * 0.9).min(270.0);
        let hill2 = 250.0 + ((xf - 540.0).abs() * 1.1).min(230.0);
        let top = hill1.min(hill2);
        for y in (top as u32)..h {
            img.put_pixel(x, y, Rgba([140, 233, 154, 255]));
        }
        // hill outlines
        for dy in 0..8u32 {
            if (top as u32) + dy < h {
                img.put_pixel(x, (top as u32) + dy, Rgba([22, 22, 22, 255]));
            }
        }
    }
    // Card
    fill_rect(&mut img, 30, 30, 270, 92, [22, 22, 22, 255]);
    fill_rect(&mut img, 36, 36, 264, 86, [255, 253, 246, 255]);
    // Frame
    fill_rect(&mut img, 0, 0, w, 6, [22, 22, 22, 255]);
    fill_rect(&mut img, 0, h - 6, w, h, [22, 22, 22, 255]);
    fill_rect(&mut img, 0, 0, 6, h, [22, 22, 22, 255]);
    fill_rect(&mut img, w - 6, 0, w, h, [22, 22, 22, 255]);
    img
}

fn error_screenshot_image() -> RgbaImage {
    let (w, h) = (1280u32, 720u32);
    let mut img = RgbaImage::new(w, h);
    for y in 0..h {
        for x in 0..w {
            img.put_pixel(x, y, Rgba([27, 27, 34, 255]));
        }
    }
    // Window
    fill_rect(&mut img, 150, 120, 1130, 600, [22, 22, 22, 255]);
    fill_rect(&mut img, 158, 128, 1122, 592, [255, 253, 246, 255]);
    // Title bar
    fill_rect(&mut img, 158, 128, 1122, 184, [255, 217, 61, 255]);
    fill_rect(&mut img, 158, 182, 1122, 188, [22, 22, 22, 255]);
    // Error icon
    let (cx, cy, rad) = (245.0f32, 290.0f32, 46.0f32);
    for y in 230..350 {
        for x in 190..310 {
            let d = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
            if d < rad {
                let color = if d > rad - 8.0 {
                    [22, 22, 22, 255]
                } else {
                    [255, 107, 107, 255]
                };
                img.put_pixel(x, y, Rgba(color));
            }
        }
    }
    // Text lines
    for (i, len) in [640u32, 520, 700, 380].iter().enumerate() {
        let y = 230 + i as u32 * 62;
        fill_rect(&mut img, 340, y, 340 + len, y + 22, [22, 22, 22, 255]);
    }
    fill_rect(&mut img, 900, 500, 1080, 548, [255, 107, 107, 255]);
    fill_rect(&mut img, 900, 500, 1080, 505, [22, 22, 22, 255]);
    fill_rect(&mut img, 900, 543, 1080, 548, [22, 22, 22, 255]);
    fill_rect(&mut img, 900, 500, 905, 548, [22, 22, 22, 255]);
    fill_rect(&mut img, 1075, 500, 1080, 548, [22, 22, 22, 255]);
    img
}

fn floorplan_image() -> RgbaImage {
    let (w, h) = (900u32, 600u32);
    let mut img = RgbaImage::new(w, h);
    for y in 0..h {
        for x in 0..w {
            img.put_pixel(x, y, Rgba([255, 253, 246, 255]));
        }
    }
    // Outer walls
    fill_rect(&mut img, 40, 40, 860, 56, [22, 22, 22, 255]);
    fill_rect(&mut img, 40, 544, 860, 560, [22, 22, 22, 255]);
    fill_rect(&mut img, 40, 40, 56, 560, [22, 22, 22, 255]);
    fill_rect(&mut img, 844, 40, 860, 560, [22, 22, 22, 255]);
    // Rooms
    fill_rect(&mut img, 56, 56, 430, 330, [209, 224, 255, 255]); // living
    fill_rect(&mut img, 430, 56, 844, 300, [255, 236, 179, 255]); // kitchen
    fill_rect(&mut img, 56, 330, 430, 544, [200, 235, 117, 255]); // bedroom
    fill_rect(&mut img, 430, 300, 844, 544, [255, 201, 201, 255]); // bath/study
                                                                   // Interior walls
    fill_rect(&mut img, 422, 56, 438, 544, [22, 22, 22, 255]);
    fill_rect(&mut img, 56, 322, 844, 338, [22, 22, 22, 255]);
    // Door gaps (re-paint room color gaps)
    fill_rect(&mut img, 422, 200, 438, 260, [209, 224, 255, 255]);
    fill_rect(&mut img, 230, 322, 300, 338, [209, 224, 255, 255]);
    // Furniture blocks
    fill_rect(&mut img, 110, 110, 290, 190, [22, 22, 22, 255]);
    fill_rect(&mut img, 116, 116, 284, 184, [255, 253, 246, 255]);
    fill_rect(&mut img, 500, 100, 720, 170, [22, 22, 22, 255]);
    fill_rect(&mut img, 506, 106, 714, 164, [255, 217, 61, 255]);
    fill_rect(&mut img, 110, 390, 300, 500, [22, 22, 22, 255]);
    fill_rect(&mut img, 116, 396, 294, 494, [255, 253, 246, 255]);
    img
}

fn save_png_blob(
    blobs_dir: &Path,
    img: &RgbaImage,
) -> Result<(String, String, String, i64), String> {
    let raw = img.clone().into_raw();
    let hash = format!("img:{}", watcher::sha256_hex(&raw));
    let png = watcher::encode_png(img)?;
    let blob_name = format!("{}.png", watcher::sha256_hex(hash.as_bytes()));
    let blob_path = blobs_dir.join(blob_name);
    std::fs::write(&blob_path, &png).map_err(|e| e.to_string())?;
    let thumb = watcher::thumbnail_data_url(img).unwrap_or_default();
    Ok((
        blob_path.to_string_lossy().to_string(),
        thumb,
        hash,
        png.len() as i64,
    ))
}

fn base(kind: &str, text: &str, key: &str, now: i64, age_min: i64) -> SeedClip {
    let created = now - age_min * 60_000;
    SeedClip {
        kind: kind.into(),
        text: text.into(),
        title: None,
        description: None,
        site_name: None,
        thumbnail_url: None,
        favicon_url: None,
        html: None,
        rtf: None,
        files: Vec::new(),
        blob_path: None,
        thumb_data: None,
        image_width: None,
        image_height: None,
        ocr_text: None,
        source_app: None,
        source_window: None,
        tags: Vec::new(),
        note: None,
        status: None,
        workspace_id: None,
        pinned: false,
        saved: false,
        archived: false,
        sensitive: false,
        use_count: 1,
        created_at: created,
        last_used_at: created,
        trashed_at: None,
        snoozed_until: None,
        content_hash: format!("seed:{key}"),
        size_bytes: text.len() as i64,
    }
}

fn remove_blob_if_unreferenced(state: &AppState, blob_path: &str) {
    let count = {
        let conn = state.db.lock().unwrap();
        db::blob_ref_count(&conn, blob_path)
    };
    if count == 0 {
        let _ = std::fs::remove_file(blob_path);
    }
}

pub fn unload_samples(state: &AppState) -> Result<usize, String> {
    let (count, blobs) = {
        let conn = state.db.lock().unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM clips WHERE is_seed = 1", [], |r| {
                r.get(0)
            })
            .unwrap_or(0);
        let blobs = db::unload_seed_data(&conn)?;
        (count as usize, blobs)
    };
    for b in blobs {
        remove_blob_if_unreferenced(state, &b);
    }
    Ok(count)
}

pub fn load_samples(app: &AppHandle, state: &AppState) -> Result<usize, String> {
    let count = load_sample_data(state)?;
    let _ = app.emit("clips-changed", ());
    Ok(count)
}

pub fn load_sample_data(state: &AppState) -> Result<usize, String> {
    let _ = unload_samples(state)?;
    let now = db::now_ms();
    let min = 60_000i64;
    let hour = 3_600_000i64;
    let day = 86_400_000i64;

    let (mood_path, mood_thumb, mood_hash, mood_bytes) =
        save_png_blob(&state.blobs_dir, &moodboard_image())?;
    let (err_path, err_thumb, err_hash, err_bytes) =
        save_png_blob(&state.blobs_dir, &error_screenshot_image())?;
    let (floor_path, floor_thumb, floor_hash, floor_bytes) =
        save_png_blob(&state.blobs_dir, &floorplan_image())?;

    let count = {
        let conn = state.db.lock().unwrap();
        let ws_stash = db::insert_seed_workspace(&conn, "Stash Desktop")?;
        let ws_projects = db::insert_seed_workspace(&conn, "Side projects")?;
        let ws_read = db::insert_seed_workspace(&conn, "Reading list")?;

        db::insert_seed_snippet(
            &conn,
            "Meeting notes",
            "## {{date}} — Meeting notes\n\nAttendees:\n- \n\nDecisions:\n- \n\nNext steps:\n- [ ] ",
        )?;
        db::insert_seed_snippet(
            &conn,
            "Friendly follow-up",
            "Hi {{name}},\n\nThanks for taking the time to chat today. I wanted to follow up on our conversation from {{date}}.\n\nBest,\n",
        )?;
        db::insert_seed_snippet(
            &conn,
            "Bug report",
            "**What happened**\n\n**Steps to reproduce**\n1. \n\n**Expected**\n\n**Environment**\n- App version:\n- OS:\n\n_Reported {{datetime}} ({{uuid}})_",
        )?;
        db::insert_seed_snippet(
            &conn,
            "Standup update",
            "Yesterday: {{date}}\n- \n\nToday:\n- \n\nBlockers:\n- None",
        )?;

        let mut clips: Vec<SeedClip> = Vec::new();

        // 1. GitHub repo link — rich card + pinned + saved + status + workspace
        let mut c = base(
            "link",
            "https://github.com/hariharen9/stash",
            "github-stash",
            now,
            12,
        );
        c.title = Some("hariharen9/stash".into());
        c.description = Some(
            "A self-hosted save-for-later app for links, notes, and images — built with React and Convex."
                .into(),
        );
        c.site_name = Some("github.com".into());
        c.thumbnail_url = Some("https://opengraph.githubassets.com/1/hariharen9/stash".into());
        c.favicon_url = Some(favicon_svg("G", "#d0bfff"));
        c.source_app = Some("Arc".into());
        c.source_window = Some("GitHub — stash".into());
        c.tags = vec!["repo".into(), "dev".into(), "open-source".into()];
        c.note = Some("Original save-for-later app. Reference for the neobrutalist UI.".into());
        c.status = Some("shortlisted".into());
        c.workspace_id = Some(ws_stash.clone());
        c.pinned = true;
        c.saved = true;
        c.use_count = 6;
        c.last_used_at = now - 2 * min;
        c.size_bytes = 48;
        clips.push(c);

        // 2. YouTube link (real working video + real thumbnail)
        let mut c = base(
            "link",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "youtube-rickroll",
            now,
            240,
        );
        c.title = Some("Rick Astley - Never Gonna Give You Up".into());
        c.description = Some("Official Music Video · 4K Remaster · Rick Astley".into());
        c.site_name = Some("YouTube".into());
        c.thumbnail_url = Some("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg".into());
        c.favicon_url = Some(favicon_svg("▶", "#ff6b6b"));
        c.source_app = Some("Chrome".into());
        c.source_window = Some("YouTube".into());
        c.tags = vec!["video".into(), "music".into(), "classic".into()];
        c.workspace_id = Some(ws_read.clone());
        c.saved = true;
        c.use_count = 2;
        c.last_used_at = now - 2 * hour;
        c.size_bytes = 43;
        clips.push(c);

        // 3. Article link (real MDN page)
        let mut c = base(
            "link",
            "https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout",
            "article-mdn-grid",
            now,
            320,
        );
        c.title = Some("CSS grid layout - MDN".into());
        c.description = Some(
            "CSS grid layout divides a page into major regions or defines relationships in size, position, and layer."
                .into(),
        );
        c.site_name = Some("developer.mozilla.org".into());
        c.thumbnail_url = Some(cover_svg(
            "CSS Grid Layout",
            "MDN Web Docs",
            "#74c0fc",
            "#ffd93d",
        ));
        c.favicon_url = Some(favicon_svg("M", "#74c0fc"));
        c.source_app = Some("Arc".into());
        c.source_window = Some("MDN Web Docs".into());
        c.tags = vec!["reading".into(), "css".into(), "web".into()];
        c.status = Some("shortlisted".into());
        c.workspace_id = Some(ws_read.clone());
        c.saved = true;
        c.use_count = 1;
        c.last_used_at = now - 3 * hour;
        c.size_bytes = 74;
        clips.push(c);

        // 4. PDF link
        let mut c = base(
            "link",
            "https://arxiv.org/pdf/1706.03762.pdf",
            "pdf-attention",
            now,
            40 * 60,
        );
        c.title = Some("Attention Is All You Need (PDF)".into());
        c.description = Some("PDF document".into());
        c.site_name = Some("arxiv.org".into());
        c.favicon_url = Some(favicon_svg("A", "#ffc9c9"));
        c.source_app = Some("Chrome".into());
        c.tags = vec!["ai".into(), "reading".into(), "pdf".into()];
        c.workspace_id = Some(ws_read.clone());
        c.saved = true;
        c.last_used_at = now - 4 * hour;
        c.size_bytes = 40;
        clips.push(c);

        // 5. Hacker News link
        let mut c = base(
            "link",
            "https://news.ycombinator.com/item?id=8863",
            "hn-dropbox",
            now,
            12 * 60,
        );
        c.title = Some("My YC app: Dropbox - Throw away your USB drive".into());
        c.description = Some("▲ 2142 · 512 comments · by dhouston".into());
        c.site_name = Some("news.ycombinator.com".into());
        c.favicon_url = Some(favicon_svg("Y", "#ffa94d"));
        c.source_app = Some("Arc".into());
        c.tags = vec!["reading".into(), "startups".into()];
        c.workspace_id = Some(ws_read.clone());
        c.saved = true;
        c.last_used_at = now - 5 * hour;
        c.size_bytes = 44;
        clips.push(c);

        // 6. Real docs link (The Rust Programming Language)
        let mut c = base(
            "link",
            "https://doc.rust-lang.org/book/",
            "docs-rust-book",
            now,
            55,
        );
        c.title = Some("The Rust Programming Language".into());
        c.description = Some("Official book covering ownership, traits, concurrency, and async Rust.".into());
        c.site_name = Some("doc.rust-lang.org".into());
        c.thumbnail_url = Some(cover_svg(
            "The Rust Book",
            "doc.rust-lang.org",
            "#ffd8a8",
            "#ffa94d",
        ));
        c.favicon_url = Some(favicon_svg("R", "#ffa94d"));
        c.source_app = Some("Chrome".into());
        c.source_window = Some("The Rust Book".into());
        c.tags = vec!["rust".into(), "docs".into(), "reading".into()];
        c.note = Some("Great chapter on smart pointers and lifetimes.".into());
        c.status = Some("follow_up".into());
        c.workspace_id = Some(ws_projects.clone());
        c.saved = true;
        c.use_count = 3;
        c.last_used_at = now - 1 * hour;
        c.size_bytes = 32;
        clips.push(c);

        // 7. Real docs link (Tauri v2)
        let mut c = base(
            "link",
            "https://v2.tauri.app/",
            "docs-tauri-v2",
            now,
            90,
        );
        c.title = Some("Tauri 2.0 Documentation".into());
        c.description = Some("Build smaller, faster, and more secure desktop & mobile apps with a web frontend.".into());
        c.site_name = Some("v2.tauri.app".into());
        c.thumbnail_url = Some(cover_svg(
            "Tauri 2.0",
            "v2.tauri.app",
            "#8ce99a",
            "#ffd93d",
        ));
        c.favicon_url = Some(favicon_svg("T", "#8ce99a"));
        c.source_app = Some("Chrome".into());
        c.tags = vec!["tauri".into(), "docs".into(), "dev".into()];
        c.status = Some("done".into());
        c.workspace_id = Some(ws_projects.clone());
        c.saved = true;
        c.last_used_at = now - 2 * hour;
        c.size_bytes = 22;
        clips.push(c);

        // 8. Spreadsheet table clip (general tech comparison)
        let table_text = "Framework\tLanguage\tBundle Size\tStars\tStatus\nReact 19\tTypeScript\t42 kB\t230k+\tAdopted\nSvelte 5\tJavaScript\t16 kB\t80k+\tShortlisted\nVue 3\tTypeScript\t34 kB\t208k+\tEvaluated\nSolid\tTypeScript\t7 kB\t33k+\tPassed";
        let mut c = base("table", table_text, "table-frameworks", now, 8 * 60);
        c.title = Some("Frontend framework comparison".into());
        c.source_app = Some("Excel".into());
        c.source_window = Some("stack-notes.xlsx".into());
        c.tags = vec!["dev".into(), "table".into(), "research".into()];
        c.workspace_id = Some(ws_projects.clone());
        c.saved = true;
        c.use_count = 2;
        c.last_used_at = now - 4 * hour;
        c.size_bytes = table_text.len() as i64;
        clips.push(c);

        // 9. Files / folders clip (general project assets)
        let files = vec![
            "C:\\Users\\demo\\Projects\\Brand Guide.pdf".to_string(),
            "C:\\Users\\demo\\Projects\\App Icon.png".to_string(),
            "C:\\Users\\demo\\Projects\\Roadmap.xlsx".to_string(),
        ];
        let mut c = base("files", &files.join("\n"), "files-assets", now, 9 * 60);
        c.files = files;
        c.title = Some("Brand Guide.pdf".into());
        c.source_app = Some("Explorer".into());
        c.source_window = Some("Projects".into());
        c.tags = vec!["design".into(), "documents".into()];
        c.workspace_id = Some(ws_projects.clone());
        c.saved = true;
        c.last_used_at = now - 5 * hour;
        c.size_bytes = 245_760;
        clips.push(c);

        // 10. Color clip — accent yellow
        let mut c = base("color", "#ffd93d", "color-yellow", now, 44);
        c.title = Some("Stash accent yellow".into());
        c.source_app = Some("Figma".into());
        c.source_window = Some("Stash Desktop — Design".into());
        c.tags = vec!["design".into(), "accent".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.use_count = 4;
        c.last_used_at = now - 15 * min;
        c.size_bytes = 7;
        clips.push(c);

        // 11. Color clip — rgb()
        let mut c = base("color", "rgb(116, 192, 252)", "color-sky", now, 70);
        c.title = Some("Sky blue".into());
        c.source_app = Some("Figma".into());
        c.source_window = Some("Stash Desktop — Design".into());
        c.tags = vec!["design".into(), "palette".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.last_used_at = now - 35 * min;
        c.size_bytes = 17;
        clips.push(c);

        // 12. Code clip — TypeScript
        let ts_code = "const shortcut = \"CmdOrCtrl+Shift+Space\";\n\nfunction openPanel() {\n  window.show();\n  window.focus();\n}\n\nexport { shortcut, openPanel };";
        let mut c = base("code", ts_code, "code-ts", now, 28);
        c.title = Some("Quick panel shortcut".into());
        c.source_app = Some("Code".into());
        c.source_window = Some("stash-desktop — lib.rs".into());
        c.tags = vec!["code".into(), "desktop".into(), "typescript".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.use_count = 2;
        c.last_used_at = now - 9 * min;
        c.size_bytes = ts_code.len() as i64;
        clips.push(c);

        // 13. Code clip — JSON
        let json_code = "{\n  \"app\": \"Stash Desktop\",\n  \"features\": [\"clipboard\", \"enrichment\", \"workspaces\"],\n  \"localFirst\": true,\n  \"sync\": false\n}";
        let mut c = base("code", json_code, "code-json", now, 130);
        c.title = Some("Sample app config".into());
        c.source_app = Some("Code".into());
        c.source_window = Some("stash.config.json".into());
        c.tags = vec!["code".into(), "json".into(), "dev".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.last_used_at = now - 1 * hour;
        c.size_bytes = json_code.len() as i64;
        clips.push(c);

        // 14. Checklist note
        let checklist = "Weekend trip packing list\n- [x] Book train tickets\n- [ ] Pack charger & power bank\n- [ ] Grab sunscreen\n- [ ] Download offline maps\n- [x] Water bottle";
        let mut c = base("text", checklist, "note-packing", now, 3 * 60);
        c.title = Some("Weekend trip packing list".into());
        c.source_app = Some("Notes".into());
        c.source_window = Some("Packing".into());
        c.tags = vec!["travel".into(), "planning".into()];
        c.saved = true;
        c.use_count = 2;
        c.last_used_at = now - 55 * min;
        c.size_bytes = checklist.len() as i64;
        clips.push(c);

        // 15. Recipe note (history)
        let recipe = "Quick 10-min garlic chili noodles\n- Boil udon or ramen noodles\n- Sizzle garlic, chili flakes, and scallions in neutral oil\n- Toss with soy sauce, black vinegar, and sesame oil";
        let mut c = base("text", recipe, "note-recipe", now, 16 * 60);
        c.title = Some("Quick garlic chili noodles".into());
        c.source_app = Some("Notes".into());
        c.source_window = Some("Recipes".into());
        c.tags = vec!["recipes".into()];
        c.last_used_at = now - 10 * hour;
        c.size_bytes = recipe.len() as i64;
        clips.push(c);

        // 16. Untagged note
        let mut c = base(
            "text",
            "Remember: the clipboard is a stream, the library is a lake.",
            "note-stream-lake",
            now,
            7 * 60,
        );
        c.source_app = Some("Notes".into());
        c.source_window = Some("Ideas".into());
        c.last_used_at = now - 7 * hour;
        c.size_bytes = 58;
        clips.push(c);

        // 17. Rich HTML + RTF memo
        let rich_text = "Quarterly planning memo\n\nThree priorities for the next quarter:\n1. Ship the clipboard engine\n2. Make link capture feel instant\n3. Keep everything local-first";
        let mut c = base("text", rich_text, "note-rich-memo", now, 5 * 60);
        c.title = Some("Quarterly planning memo".into());
        c.html = Some("<h2>Quarterly planning memo</h2><ol><li>Ship the clipboard engine</li><li>Make link capture feel instant</li><li>Keep everything local-first</li></ol>".into());
        c.rtf = Some("{\\rtf1\\ansi\\deff0 {\\b Quarterly planning memo}\\par 1. Ship the clipboard engine\\par 2. Make link capture feel instant\\par 3. Keep everything local-first}".into());
        c.source_app = Some("Browser".into());
        c.source_window = Some("Docs — Quarterly planning".into());
        c.tags = vec!["work".into(), "planning".into()];
        c.saved = true;
        c.last_used_at = now - 3 * hour;
        c.size_bytes = rich_text.len() as i64;
        clips.push(c);

        // 18. Image — generated moodboard
        let mut c = base("image", "", "img-moodboard", now, 5 * 60);
        c.title = Some("Moodboard — hills & sun".into());
        c.blob_path = Some(mood_path);
        c.thumb_data = Some(mood_thumb);
        c.image_width = Some(800);
        c.image_height = Some(480);
        c.source_app = Some("Figma".into());
        c.source_window = Some("Moodboard.fig".into());
        c.tags = vec!["design".into(), "inspiration".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.use_count = 2;
        c.last_used_at = now - 3 * hour;
        c.content_hash = format!("seed:{mood_hash}");
        c.size_bytes = mood_bytes;
        clips.push(c);

        // 19. Image — error screenshot with OCR text
        let mut c = base("image", "", "img-error", now, 11 * 60);
        c.title = Some("Error screenshot — port 1420".into());
        c.blob_path = Some(err_path);
        c.thumb_data = Some(err_thumb);
        c.image_width = Some(1280);
        c.image_height = Some(720);
        c.ocr_text =
            Some("Connection refused — retry after checking the local server port 1420.".into());
        c.source_app = Some("Screenshot".into());
        c.source_window = Some("Stash Desktop".into());
        c.tags = vec!["debug".into(), "screenshot".into()];
        c.saved = true;
        c.last_used_at = now - 8 * hour;
        c.content_hash = format!("seed:{err_hash}");
        c.size_bytes = err_bytes;
        clips.push(c);

        // 20. Image — wireframe layout sketch
        let mut c = base("image", "", "img-wireframe", now, 6 * 60);
        c.title = Some("UI Wireframe — Dashboard grid".into());
        c.blob_path = Some(floor_path);
        c.thumb_data = Some(floor_thumb);
        c.image_width = Some(900);
        c.image_height = Some(600);
        c.source_app = Some("Explorer".into());
        c.source_window = Some("Wireframe.png".into());
        c.tags = vec!["design".into(), "wireframe".into()];
        c.workspace_id = Some(ws_projects.clone());
        c.saved = true;
        c.last_used_at = now - 6 * hour;
        c.content_hash = format!("seed:{floor_hash}");
        c.size_bytes = floor_bytes;
        clips.push(c);

        // 21. Sensitive clip (masked)
        let mut c = base(
            "text",
            "sk-live-demo-thisIsASampleSensitiveTokenDoNotUse",
            "note-sensitive",
            now,
            6 * 60,
        );
        c.title = Some("Demo API key (masked)".into());
        c.source_app = Some("Terminal".into());
        c.source_window = Some("bash".into());
        c.tags = vec!["secret".into()];
        c.sensitive = true;
        c.note = Some("Masked automatically — click Reveal to view.".into());
        c.last_used_at = now - 6 * hour;
        c.size_bytes = 48;
        clips.push(c);

        // 22. Snoozed clip (future)
        let mut c = base(
            "text",
            "Renew domain name before Friday",
            "note-snoozed",
            now,
            2 * 60,
        );
        c.title = Some("Renew domain name".into());
        c.source_app = Some("Notes".into());
        c.tags = vec!["reminder".into(), "follow-up".into()];
        c.workspace_id = Some(ws_projects.clone());
        c.saved = true;
        c.snoozed_until = Some(now + 2 * day + 9 * hour);
        c.last_used_at = now - 30 * min;
        c.size_bytes = 31;
        clips.push(c);

        // 23. Old saved clip for Resurface view
        let mut c = base(
            "text",
            "Notes from The Almanack of Naval Ravikant:\n- Play long-term games with long-term people\n- Learn to sell, learn to build\n- Reading is the ultimate meta-skill",
            "note-resurface",
            now,
            6 * day / min,
        );
        c.title = Some("Almanack of Naval Ravikant — notes".into());
        c.source_app = Some("Notes".into());
        c.tags = vec!["reading".into(), "books".into()];
        c.workspace_id = Some(ws_read.clone());
        c.saved = true;
        c.use_count = 1;
        c.last_used_at = now - 6 * day;
        c.size_bytes = 160;
        clips.push(c);

        // 24. Archived clip
        let mut c = base(
            "text",
            "Q3 reading list — finished all 4 books. Keeping in archive for reference.",
            "note-archived",
            now,
            20 * day / min,
        );
        c.title = Some("Q3 reading list".into());
        c.source_app = Some("Notes".into());
        c.tags = vec!["reading".into()];
        c.workspace_id = Some(ws_read.clone());
        c.saved = true;
        c.archived = true;
        c.last_used_at = now - 20 * day;
        c.size_bytes = 74;
        clips.push(c);

        // 25. Trashed clip
        let mut c = base(
            "text",
            "Old Wi-Fi password draft (you can restore or delete forever from Trash).",
            "note-trashed",
            now,
            2 * day / min,
        );
        c.source_app = Some("Notes".into());
        c.trashed_at = Some(now - 2 * hour);
        c.last_used_at = now - 2 * day;
        c.size_bytes = 70;
        clips.push(c);

        // 26–39. Smart Clip showcase (all 14 smart sub-types)
        // 26. JWT token (demo payload, valid future expiry)
        let jwt_demo = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEyMzQ1NiIsIm5hbWUiOiJIYXJpaGFyZW4iLCJpc3MiOiJzdGFzaC1kZXNrdG9wIiwicm9sZSI6ImFkbWluIiwiZXhwIjoyMDk5OTk5OTk5fQ.demoSignatureNotARealSecretKey";
        let mut c = base("text", jwt_demo, "smart-jwt", now, 18);
        c.title = Some("Sample JWT token".into());
        c.source_app = Some("Terminal".into());
        c.source_window = Some("auth-debug.log".into());
        c.tags = vec!["auth".into(), "dev".into(), "smart".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.last_used_at = now - 18 * min;
        c.size_bytes = jwt_demo.len() as i64;
        clips.push(c);

        // 27. CLI command (safe)
        let cli_cmd = "docker compose up -d --build && docker compose logs -f api";
        let mut c = base("text", cli_cmd, "smart-cli", now, 24);
        c.title = Some("Rebuild Docker stack".into());
        c.source_app = Some("Terminal".into());
        c.source_window = Some("stash-api — zsh".into());
        c.tags = vec!["cli".into(), "docker".into(), "smart".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.use_count = 5;
        c.last_used_at = now - 24 * min;
        c.size_bytes = cli_cmd.len() as i64;
        clips.push(c);

        // 28. CLI command (destructive warning)
        let danger_cmd = "git push --force origin main";
        let mut c = base("text", danger_cmd, "smart-cli-danger", now, 36);
        c.title = Some("Force push main".into());
        c.source_app = Some("Terminal".into());
        c.tags = vec!["git".into(), "cli".into(), "smart".into()];
        c.last_used_at = now - 36 * min;
        c.size_bytes = danger_cmd.len() as i64;
        clips.push(c);

        // 29. .env configuration (with secret masking)
        let env_text = "PORT=8080\nNODE_ENV=production\nDATABASE_URL=postgres://user:pass@localhost:5432/stash\nAPI_SECRET_KEY=demo_secret_value_not_real\nENABLE_OCR=true";
        let mut c = base("text", env_text, "smart-env", now, 42);
        c.title = Some(".env.example".into());
        c.source_app = Some("Code".into());
        c.source_window = Some("stash-desktop — .env.example".into());
        c.tags = vec!["env".into(), "config".into(), "smart".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.last_used_at = now - 42 * min;
        c.size_bytes = env_text.len() as i64;
        clips.push(c);

        // 30. UUID v7 (with embedded timestamp)
        let uuid_v7 = "01941f2e-8a3b-7c4d-9e5f-1a2b3c4d5e6f";
        let mut c = base("text", uuid_v7, "smart-uuid", now, 48);
        c.title = Some("Request trace UUID v7".into());
        c.source_app = Some("Code".into());
        c.tags = vec!["id".into(), "smart".into()];
        c.last_used_at = now - 48 * min;
        c.size_bytes = uuid_v7.len() as i64;
        clips.push(c);

        // 31. Cron schedule
        let cron_expr = "0 9 * * 1-5";
        let mut c = base("text", cron_expr, "smart-cron", now, 62);
        c.title = Some("Weekday digest cron".into());
        c.source_app = Some("Code".into());
        c.tags = vec!["cron".into(), "ops".into(), "smart".into()];
        c.last_used_at = now - 62 * min;
        c.size_bytes = cron_expr.len() as i64;
        clips.push(c);

        // 32. GPS coordinates
        let coords_text = "12.9716, 77.5946";
        let mut c = base("text", coords_text, "smart-coords", now, 78);
        c.title = Some("Bengaluru meetup spot".into());
        c.source_app = Some("Chrome".into());
        c.tags = vec!["location".into(), "travel".into(), "smart".into()];
        c.last_used_at = now - 78 * min;
        c.size_bytes = coords_text.len() as i64;
        clips.push(c);

        // 33. IPv4 address
        let ip_text = "192.168.1.42";
        let mut c = base("text", ip_text, "smart-ip", now, 85);
        c.title = Some("Local dev server IP".into());
        c.source_app = Some("Terminal".into());
        c.tags = vec!["network".into(), "smart".into()];
        c.last_used_at = now - 85 * min;
        c.size_bytes = ip_text.len() as i64;
        clips.push(c);

        // 34. Unix timestamp
        let ts_text = "1735689600";
        let mut c = base("text", ts_text, "smart-datetime", now, 95);
        c.title = Some("Release freeze epoch".into());
        c.source_app = Some("Terminal".into());
        c.tags = vec!["time".into(), "smart".into()];
        c.last_used_at = now - 95 * min;
        c.size_bytes = ts_text.len() as i64;
        clips.push(c);

        // 35. Email address
        let email_text = "hello@hariharen.space";
        let mut c = base("text", email_text, "smart-email", now, 110);
        c.title = Some("Creator contact".into());
        c.source_app = Some("Arc".into());
        c.tags = vec!["contact".into(), "smart".into()];
        c.last_used_at = now - 110 * min;
        c.size_bytes = email_text.len() as i64;
        clips.push(c);

        // 36. Phone number
        let phone_text = "+1 (415) 555-0199";
        let mut c = base("text", phone_text, "smart-phone", now, 120);
        c.title = Some("Demo support hotline".into());
        c.source_app = Some("Notes".into());
        c.tags = vec!["contact".into(), "smart".into()];
        c.last_used_at = now - 120 * min;
        c.size_bytes = phone_text.len() as i64;
        clips.push(c);

        // 37. Regex literal
        let regex_text = "/^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$/i";
        let mut c = base("text", regex_text, "smart-regex", now, 140);
        c.title = Some("Email validator regex".into());
        c.source_app = Some("Code".into());
        c.tags = vec!["regex".into(), "dev".into(), "smart".into()];
        c.last_used_at = now - 140 * min;
        c.size_bytes = regex_text.len() as i64;
        clips.push(c);

        // 38. SemVer
        let semver_text = "v2.4.0-beta.1";
        let mut c = base("text", semver_text, "smart-semver", now, 155);
        c.title = Some("Next release tag".into());
        c.source_app = Some("Terminal".into());
        c.tags = vec!["release".into(), "smart".into()];
        c.last_used_at = now - 155 * min;
        c.size_bytes = semver_text.len() as i64;
        clips.push(c);

        // 39. Markdown note
        let md_text = "## v0.3.0 Checklist\n\n> Keep everything **fast** and **local-first**.\n\n- Dynamic bento cards\n- Smart clip detection (`14` types)\n- Safe React markdown preview";
        let mut c = base("text", md_text, "smart-markdown", now, 175);
        c.title = Some("Release notes draft".into());
        c.source_app = Some("Notes".into());
        c.tags = vec!["markdown".into(), "release".into(), "smart".into()];
        c.workspace_id = Some(ws_stash.clone());
        c.saved = true;
        c.last_used_at = now - 175 * min;
        c.size_bytes = md_text.len() as i64;
        clips.push(c);

        let count = clips.len();
        for clip in clips {
            db::insert_seed_clip(&conn, clip)?;
        }
        count
    };

    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Settings;
    use std::sync::Mutex;

    #[test]
    fn sample_pack_loads_images_and_unloads_cleanly() {
        let dir = std::env::temp_dir().join(format!("stash-seed-test-{}", uuid::Uuid::new_v4()));
        let blobs = dir.join("blobs");
        std::fs::create_dir_all(&blobs).unwrap();
        let conn = db::open_db(Path::new(":memory:")).unwrap();
        let state = AppState {
            db: Mutex::new(conn),
            data_dir: dir.clone(),
            blobs_dir: blobs.clone(),
            settings: Mutex::new(Settings::default()),
            suppress_hash: Mutex::new(None),
            previous_target: Mutex::new(None),
            vault: Mutex::new(crate::state::VaultSession::new()),
            main_building: std::sync::atomic::AtomicBool::new(false),
            panel_building: std::sync::atomic::AtomicBool::new(false),
            panel_shown_at: Mutex::new(None),
        };

        let count = load_sample_data(&state).unwrap();
        assert!(count >= 20, "expected a rich sample pack, got {count}");
        {
            let conn = state.db.lock().unwrap();
            let total: i64 = conn
                .query_row("SELECT COUNT(*) FROM clips WHERE is_seed = 1", [], |r| {
                    r.get(0)
                })
                .unwrap();
            assert_eq!(total as usize, count);
            let clips = db::list_clips(&conn, Some("all"), None, None).unwrap();
            assert!(clips.iter().any(|c| c.kind == "table"));
            assert!(clips.iter().any(|c| c.kind == "files"));
            assert!(clips
                .iter()
                .any(|c| c.kind == "image" && c.ocr_text.is_some()));
            assert!(clips.iter().any(|c| c.sensitive));
            assert!(clips.iter().any(|c| c.snoozed_until.is_some()));
            assert!(clips
                .iter()
                .any(|c| c.kind == "link" && c.thumbnail_url.is_some() && c.description.is_some()));
            assert_eq!(db::list_workspaces(&conn).unwrap().len(), 3);
            assert_eq!(db::list_snippets(&conn).unwrap().len(), 4);
            let trashed = db::list_clips(&conn, Some("trash"), None, None).unwrap();
            assert_eq!(trashed.len(), 1);
            let archived = db::list_clips(&conn, Some("archived"), None, None).unwrap();
            assert_eq!(archived.len(), 1);
        }
        let blob_count = std::fs::read_dir(&blobs).unwrap().count();
        assert_eq!(blob_count, 3);

        let removed = unload_samples(&state).unwrap();
        assert_eq!(removed, count);
        {
            let conn = state.db.lock().unwrap();
            assert!(db::list_clips(&conn, None, None, None).unwrap().is_empty());
            assert!(db::list_workspaces(&conn).unwrap().is_empty());
            assert!(db::list_snippets(&conn).unwrap().is_empty());
        }
        assert_eq!(std::fs::read_dir(&blobs).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
