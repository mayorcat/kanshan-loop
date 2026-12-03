use tauri::{State, WebviewWindow};

use crate::error::{AppError, AppResult};
use crate::window::{BUBBLE_LABEL, WORKBENCH_LABEL};

use super::client::ModelClient;
use super::config::ModelConfigView;
use super::settings::ModelSettings;

fn ensure_chat_window(window: &WebviewWindow) -> AppResult<()> {
    let label = window.label();
    if label != BUBBLE_LABEL && label != WORKBENCH_LABEL {
        return Err(AppError::new(
            "WINDOW_SCOPE",
            "该命令只允许轻聊或工作台调用",
        ));
    }
    Ok(())
}

fn ensure_workbench(window: &WebviewWindow) -> AppResult<()> {
    if window.label() != WORKBENCH_LABEL {
        return Err(AppError::new(
            "WINDOW_SCOPE",
            "该命令只允许工作台调用",
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn get_model_config(
    window: WebviewWindow,
    settings: State<'_, ModelSettings>,
) -> AppResult<ModelConfigView> {
    ensure_chat_window(&window)?;
    settings.view()
}

#[tauri::command]
pub fn save_model_config(
    window: WebviewWindow,
    settings: State<'_, ModelSettings>,
    base_url: String,
    model: String,
    api_key: Option<String>,
) -> AppResult<ModelConfigView> {
    ensure_workbench(&window)?;
    settings.save(&base_url, &model, api_key.as_deref())
}

#[tauri::command]
pub fn clear_model_api_key(
    window: WebviewWindow,
    settings: State<'_, ModelSettings>,
) -> AppResult<ModelConfigView> {
    ensure_workbench(&window)?;
    settings.clear_key()
}

#[tauri::command]
pub async fn test_model_connection(
    window: WebviewWindow,
    settings: State<'_, ModelSettings>,
) -> AppResult<()> {
    ensure_workbench(&window)?;
    let config = settings.config_snapshot()?;
    let key = settings.key()?;
    let client = ModelClient::new()?;
    client.test_connection(&config, key.as_deref()).await
}
