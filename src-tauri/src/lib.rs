use std::sync::Mutex;

use tauri::{Manager, WindowEvent};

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
        .invoke_handler(tauri::generate_handler![commands::shell_get_state])
        .setup(|app| {
            if let Some(companion) = app.get_webview_window(window::WINDOW_LABEL) {
                window::setup(&companion)?;
            }
            tray::create(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
                if let Some(state) = window
                    .app_handle()
                    .try_state::<Mutex<app_state::ShellState>>()
                {
                    if let Ok(mut guard) = state.lock() {
                        guard.visible = false;
                    }
                }
                let _ = tray::refresh(window.app_handle());
            }
            WindowEvent::ScaleFactorChanged { .. } => {
                if let Some(companion) = window
                    .app_handle()
                    .get_webview_window(window.label())
                {
                    let _ = window::reapply_after_scale(&companion);
                }
            }
            WindowEvent::Moved(_) => {
                if let Some(companion) = window
                    .app_handle()
                    .get_webview_window(window.label())
                {
                    let _ = window::enforce_placement(&companion);
                }
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("failed to run Kanshan companion");
}
