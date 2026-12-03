use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::app_state::{ShellError, ShellState};
use crate::window::{BUBBLE_LABEL, WINDOW_LABEL, WORKBENCH_LABEL};

const PAGES: [&str; 1] = ["settings"];

#[derive(Clone, serde::Serialize)]
struct WorkbenchNavigate {
    page: String,
}

#[tauri::command]
pub fn shell_get_state(
    window: WebviewWindow,
    state: State<'_, Mutex<ShellState>>,
) -> Result<ShellState, ShellError> {
    if window.label() != WINDOW_LABEL {
        return Err(ShellError::window_scope());
    }
    state
        .lock()
        .map(|guard| *guard)
        .map_err(|_| ShellError::state_unavailable())
}

#[tauri::command]
pub fn open_bubble(window: WebviewWindow, app: AppHandle) -> Result<(), ShellError> {
    if window.label() != WINDOW_LABEL {
        return Err(ShellError::window_scope());
    }
    crate::window::open_bubble(&app, &window).map_err(|_| ShellError::bubble_unavailable())
}

#[tauri::command]
pub fn hide_bubble(window: WebviewWindow, app: AppHandle) -> Result<(), ShellError> {
    if window.label() != BUBBLE_LABEL {
        return Err(ShellError::window_scope());
    }
    crate::window::hide_bubble(&app).map_err(|_| ShellError::bubble_unavailable())
}

#[tauri::command]
pub fn open_workbench(
    window: WebviewWindow,
    app: AppHandle,
    page: Option<String>,
) -> Result<(), ShellError> {
    let label = window.label();
    if label != WINDOW_LABEL && label != BUBBLE_LABEL {
        return Err(ShellError::window_scope());
    }
    if let Some(ref page) = page {
        if !PAGES.contains(&page.as_str()) {
            return Err(ShellError::invalid_page());
        }
    }

    let workbench = app
        .get_webview_window(WORKBENCH_LABEL)
        .ok_or_else(ShellError::workbench_unavailable)?;
    workbench
        .show()
        .and_then(|_| workbench.unminimize())
        .and_then(|_| workbench.set_focus())
        .map_err(|_| ShellError::workbench_unavailable())?;

    if let Some(page) = page {
        let _ = app.emit("workbench-navigate-v1", WorkbenchNavigate { page });
    }
    Ok(())
}
