use std::sync::Mutex;

use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::app_state::{ShellError, ShellState};
use crate::window::{WINDOW_LABEL, WORKBENCH_LABEL};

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
pub fn open_workbench(window: WebviewWindow, app: AppHandle) -> Result<(), ShellError> {
    if window.label() != WINDOW_LABEL {
        return Err(ShellError::window_scope());
    }
    let workbench = app
        .get_webview_window(WORKBENCH_LABEL)
        .ok_or_else(ShellError::workbench_unavailable)?;
    workbench
        .show()
        .and_then(|_| workbench.unminimize())
        .and_then(|_| workbench.set_focus())
        .map_err(|_| ShellError::workbench_unavailable())
}
