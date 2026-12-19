mod commands;
mod db;
mod metadata;
mod models;
mod ocr;
mod platform;
mod seed;
mod state;
mod vault;
mod watcher;

pub(crate) use commands::prune_state;

use commands::settings::{validate_hotkey, DEFAULT_HOTKEY};
use commands::snip::open_snip;
use commands::vault::lock_vault_now;
use state::{AppState, PreviousTarget, VaultSession};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

fn main_is_visible(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .map(|w| w.is_visible().unwrap_or(false))
        .unwrap_or(false)
}

/// Hide the Quick Panel when the main window is open (keep it warm for instant
/// hotkey re-open). When the app is in tray mode, destroy it to release memory.
pub(crate) fn hide_panel_window(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.emit("panel-hidden", ());
        if main_is_visible(app) {
            let _ = panel.hide();
        } else {
            let _ = panel.destroy();
        }
    }
}

/// Close every webview so the tray-only app keeps just the lightweight Rust
/// backend in memory.
fn destroy_all_windows(app: &AppHandle) {
    {
        let state = app.state::<AppState>();
        *state.snip.lock().unwrap() = None;
        *state.previous_target.lock().unwrap() = None;
    }
    for label in ["panel", "snip", "main"] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.destroy();
        }
    }
}

pub(crate) fn build_main_window(
    app: &AppHandle,
    open_vault_on_load: bool,
) -> Result<WebviewWindow, String> {
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Stash Desktop")
        .inner_size(1240.0, 840.0)
        .min_inner_size(940.0, 620.0)
        .resizable(true)
        .center();
    if open_vault_on_load {
        builder = builder.on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished {
                let _ = webview.emit("open-vault", ());
            }
        });
    }
    builder.build().map_err(|e| e.to_string())
}

pub(crate) fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    let state = app.state::<AppState>();
    if state.main_building.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let res = build_main_window(&app, false);
        app.state::<AppState>()
            .main_building
            .store(false, Ordering::SeqCst);
        match res {
            Ok(window) => {
                let _ = window.show();
                let _ = window.set_focus();
            }
            Err(e) => eprintln!("[stash] failed to create main window: {e}"),
        }
    });
}

fn build_panel_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("index.html".into()))
        .title("Stash Quick Panel")
        .inner_size(820.0, 600.0)
        .min_inner_size(640.0, 420.0)
        .resizable(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())
}

/// Position the Quick Panel near the cursor, clamped to the active monitor.
fn position_panel(panel: &WebviewWindow) {
    let cursor = match panel.cursor_position() {
        Ok(p) => p,
        Err(_) => {
            let _ = panel.center();
            return;
        }
    };
    let size = panel
        .outer_size()
        .unwrap_or(tauri::PhysicalSize::new(820, 600));
    let monitor = panel
        .monitor_from_point(cursor.x, cursor.y)
        .ok()
        .flatten()
        .or_else(|| panel.current_monitor().ok().flatten())
        .or_else(|| panel.primary_monitor().ok().flatten());

    let (mx, my, mw, mh) = if let Some(m) = monitor {
        let mp = m.position();
        let ms = m.size();
        (mp.x as f64, mp.y as f64, ms.width as f64, ms.height as f64)
    } else {
        (0.0, 0.0, 1920.0, 1080.0)
    };

    let pw = size.width as f64;
    let ph = size.height as f64;

    let mut x = cursor.x - pw / 2.0;
    let mut y = cursor.y + 18.0;
    if y + ph > my + mh - 10.0 {
        y = cursor.y - ph - 18.0;
    }
    if y < my + 10.0 {
        y = my + 10.0;
    }

    let min_x = mx + 10.0;
    let max_x = mx + mw - pw - 10.0;
    if max_x > min_x {
        x = x.clamp(min_x, max_x);
    } else {
        x = mx + (mw - pw) / 2.0;
    }
    let min_y = my + 10.0;
    let max_y = my + mh - ph - 10.0;
    if max_y > min_y {
        y = y.clamp(min_y, max_y);
    } else {
        y = my + 10.0;
    }

    let _ = panel.set_position(tauri::PhysicalPosition::new(
        x.round() as i32,
        y.round() as i32,
    ));
}

pub(crate) fn show_panel_now(app: &AppHandle) {
    let state = app.state::<AppState>();
    let hwnd = platform::foreground_hwnd();
    let (app_name, window_title) = platform::foreground_info();
    *state.previous_target.lock().unwrap() = Some(PreviousTarget {
        hwnd,
        app: app_name,
        window: window_title,
    });

    if let Some(panel) = app.get_webview_window("panel") {
        position_panel(&panel);
        *state.panel_shown_at.lock().unwrap() = Some(Instant::now());
        let _ = panel.show();
        let _ = panel.set_focus();
        let _ = panel.emit("panel-shown", ());
        return;
    }
    if state.panel_building.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let res = build_panel_window(&app).map(|panel| {
            position_panel(&panel);
            *app.state::<AppState>().panel_shown_at.lock().unwrap() = Some(Instant::now());
            let _ = panel.show();
            let _ = panel.set_focus();
            let _ = panel.emit("panel-shown", ());
        });
        app.state::<AppState>()
            .panel_building
            .store(false, Ordering::SeqCst);
        if let Err(e) = res {
            eprintln!("[stash] failed to create Quick Panel: {e}");
        }
    });
}

fn toggle_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        if panel.is_visible().unwrap_or(false) {
            hide_panel_window(app);
        } else {
            show_panel_now(app);
        }
    } else {
        show_panel_now(app);
    }
}

fn setup_tray(app: &mut tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

    let show_i = MenuItem::with_id(app, "show", "Open Stash", true, None::<&str>)?;
    let panel_i = MenuItem::with_id(app, "panel", "Quick Panel", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_i, &panel_i, &quit_i])?;

    let _tray = TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "panel" => toggle_panel(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

pub fn run() {
    let snip_shortcut: Shortcut = "CommandOrControl+Shift+Alt+S"
        .parse()
        .expect("valid snip shortcut");
    let snip_shortcut_handler = snip_shortcut;
    let snip_shortcut_setup = snip_shortcut;

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|arg| arg == "--panel") {
                toggle_panel(app);
            } else {
                show_main(app);
            }
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        if shortcut == &snip_shortcut_handler {
                            if let Err(e) = open_snip(app) {
                                eprintln!("[stash] snip failed: {e}");
                            }
                        } else {
                            toggle_panel(app);
                        }
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
            let blobs_dir = data_dir.join("blobs");
            std::fs::create_dir_all(&blobs_dir).map_err(|e| e.to_string())?;

            let conn = db::open_db(&data_dir.join("stash.db"))?;
            let settings = db::get_settings(&conn);

            app.manage(AppState {
                db: Mutex::new(conn),
                data_dir,
                blobs_dir,
                settings: Mutex::new(settings),
                suppress_hash: Mutex::new(None),
                previous_target: Mutex::new(None),
                snip: Mutex::new(None),
                vault: Mutex::new(VaultSession::new()),
                main_building: AtomicBool::new(false),
                panel_building: AtomicBool::new(false),
                snip_building: AtomicBool::new(false),
                panel_shown_at: Mutex::new(None),
            });

            {
                let state = app.state::<AppState>();
                prune_state(&state);
                let conn = state.db.lock().unwrap();
                let _ = vault::purge_expired_vault_trash(&conn);
            }

            // Register the configured global shortcut, falling back to the default
            // if the stored shortcut is invalid or unavailable.
            {
                let state = app.state::<AppState>();
                let desired = { state.settings.lock().unwrap().hotkey.clone() };
                let desired_ok = validate_hotkey(&desired).is_ok()
                    && app.global_shortcut().register(desired.as_str()).is_ok();
                if !desired_ok {
                    if let Err(e) = app.global_shortcut().register(DEFAULT_HOTKEY) {
                        eprintln!("[stash] failed to register default shortcut: {e}");
                    } else if desired != DEFAULT_HOTKEY {
                        let mut guard = state.settings.lock().unwrap();
                        guard.hotkey = DEFAULT_HOTKEY.to_string();
                        let conn = state.db.lock().unwrap();
                        let _ = db::save_settings(&conn, &guard);
                    }
                }
            }

            // Optional second global shortcut for Snip & Stash.
            if let Err(e) = app.global_shortcut().register(snip_shortcut_setup) {
                eprintln!("[stash] could not register snip shortcut: {e}");
            }

            setup_tray(app)?;

            watcher::spawn_clipboard_watcher(app.handle().clone());
            vault::spawn_vault_auto_lock(app.handle().clone());

            // Autostart (and explicit `--hidden`) boots straight to the tray with
            // zero webviews; windows are created lazily on demand.
            let launched_hidden = std::env::args().any(|arg| arg == "--hidden");
            if !launched_hidden {
                build_main_window(app.handle(), false)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::clips::list_clips,
            commands::clips::list_clips_paged,
            commands::clips::get_clip,
            commands::clips::create_clip,
            commands::clips::update_clip,
            commands::clips::trash_clip,
            commands::clips::restore_clip,
            commands::clips::purge_clip,
            commands::clips::empty_trash,
            commands::clips::clear_history,
            commands::clips::get_clip_image,
            commands::clips::get_clip_thumbnail,
            commands::clips::paste_clip,
            commands::clips::copy_text,
            commands::clips::paste_text,
            commands::clips::get_target_app,
            commands::clips::ocr_available,
            commands::clips::ocr_engine,
            commands::clips::ocr_clip,
            commands::clips::enrich_clip,
            commands::meta::show_main_window,
            commands::meta::show_panel,
            commands::meta::hide_panel,
            commands::meta::list_snippets,
            commands::meta::save_snippet,
            commands::meta::delete_snippet,
            commands::meta::list_workspaces,
            commands::meta::save_workspace,
            commands::meta::delete_workspace,
            commands::meta::bulk_import,
            commands::meta::save_export,
            commands::meta::load_samples,
            commands::meta::unload_samples,
            commands::snip::start_snip,
            commands::snip::get_snip_info,
            commands::snip::finish_snip,
            commands::snip::cancel_snip,
            commands::vault::vault_status,
            commands::vault::vault_setup,
            commands::vault::vault_unlock,
            commands::vault::vault_lock,
            commands::vault::vault_change_passphrase,
            commands::vault::vault_destroy,
            commands::vault::vault_list_items,
            commands::vault::vault_create_item,
            commands::vault::vault_update_item,
            commands::vault::vault_set_pinned,
            commands::vault::vault_trash,
            commands::vault::vault_restore,
            commands::vault::vault_purge,
            commands::vault::vault_empty_trash,
            commands::vault::vault_move_clip,
            commands::vault::vault_get_item_image,
            commands::vault::vault_paste_item,
            commands::vault::open_vault_in_main,
            commands::settings::get_settings,
            commands::settings::update_settings,
            commands::settings::get_autostart,
            commands::settings::set_autostart,
        ])
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" && !cfg!(debug_assertions) {
                    api.prevent_close();
                    let app = window.app_handle();
                    lock_vault_now(app);
                    destroy_all_windows(app);
                }
            }
            tauri::WindowEvent::Focused(false) => {
                if window.label() == "panel" && window.is_visible().unwrap_or(false) {
                    let app = window.app_handle();
                    let recent = app
                        .state::<AppState>()
                        .panel_shown_at
                        .lock()
                        .unwrap()
                        .map(|t| t.elapsed() < Duration::from_millis(500))
                        .unwrap_or(false);
                    if !recent {
                        hide_panel_window(app);
                    }
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("error while building Stash Desktop");

    // Keep the lightweight tray backend alive when all webview windows are
    // destroyed. Explicit quits (tray -> Quit / app.exit) pass a code and exit.
    app.run(|_app, event| {
        if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
            if code.is_none() && !cfg!(debug_assertions) {
                api.prevent_exit();
            }
        }
    });
}
