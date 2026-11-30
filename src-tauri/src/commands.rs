use std::sync::Mutex;

use tauri::{State, WebviewWindow};

use crate::app_state::{ShellError, ShellState};
use crate::window::WINDOW_LABEL;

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
