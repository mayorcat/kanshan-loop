use tauri::{AppHandle, Manager, Wry};

/// 第二个实例启动时，恢复并聚焦已在运行的角色窗口。
pub fn plugin() -> tauri::plugin::TauriPlugin<Wry> {
    tauri_plugin_single_instance::init(|app: &AppHandle<Wry>, _argv, _cwd| {
        if let Some(companion) = app.get_webview_window(crate::window::WINDOW_LABEL) {
            let _ = crate::window::show(&companion);
            let _ = crate::tray::refresh(app);
        }
    })
}
