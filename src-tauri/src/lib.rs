use std::sync::Mutex;
use std::time::Duration;

use tauri::{Manager, WindowEvent};

pub mod connector;

mod app_state;
mod commands;
mod geometry;
mod single_instance;
mod tray;
mod window;

pub fn run() {
    tauri::Builder::default()
        .plugin(single_instance::plugin())
        .manage(Mutex::new(app_state::ShellState::default()))
        .invoke_handler(tauri::generate_handler![
            commands::shell_get_state,
            commands::open_workbench
        ])
        .setup(|app| {
            if let Some(companion) = app.get_webview_window(window::WINDOW_LABEL) {
                window::setup(&companion)?;
            }
            tray::create(app.handle())?;

            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut last_seen = window::move_sequence();
                loop {
                    std::thread::sleep(Duration::from_secs(1));
                    let current = window::move_sequence();
                    if current != last_seen {
                        last_seen = current;
                        continue;
                    }
                    if let Some(companion) = handle.get_webview_window(window::WINDOW_LABEL) {
                        if companion.is_visible().unwrap_or(false) {
                            let _ = window::enforce_placement(&companion);
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == window::WORKBENCH_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }
            if window.label() != window::WINDOW_LABEL {
                return;
            }

            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    if let Some(companion) = window
                        .app_handle()
                        .get_webview_window(window::WINDOW_LABEL)
                    {
                        let _ = window::hide(&companion);
                    } else {
                        let _ = window.hide();
                    }
                    let _ = tray::refresh(window.app_handle());
                }
                WindowEvent::ScaleFactorChanged { .. } => {
                    if let Some(companion) = window
                        .app_handle()
                        .get_webview_window(window::WINDOW_LABEL)
                    {
                        let _ = window::reapply_after_scale(&companion);
                    }
                }
                WindowEvent::Moved(_) => {
                    // 拖动期间只记录活动；等停止移动后由 watchdog 统一夹紧，避免拖动抖动。
                    window::note_move();
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to run Kanshan companion");
}
