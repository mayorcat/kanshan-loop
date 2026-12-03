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

/// 只接受可公开访问的网页链接；本地路径、脚本协议与带空白或控制字符的输入一律拒绝。
pub fn validate_external_url(raw: &str) -> Result<String, ShellError> {
    let url = raw.trim();
    if url.is_empty() || url.len() > 2048 {
        return Err(ShellError::invalid_link());
    }
    if url.chars().any(|ch| ch.is_whitespace() || ch.is_control()) {
        return Err(ShellError::invalid_link());
    }
    let lower = url.to_ascii_lowercase();
    let rest = if let Some(rest) = lower.strip_prefix("https://") {
        rest
    } else if let Some(rest) = lower.strip_prefix("http://") {
        rest
    } else {
        return Err(ShellError::invalid_link());
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() || !host.contains('.') {
        return Err(ShellError::invalid_link());
    }
    if host.contains('@') || host.contains('\\') {
        return Err(ShellError::invalid_link());
    }
    Ok(url.to_string())
}

/// 用系统默认浏览器打开原文链接；只允许工作台调用，且只接受网页链接。
#[tauri::command]
pub fn open_external(window: WebviewWindow, url: String) -> Result<(), ShellError> {
    if window.label() != WORKBENCH_LABEL {
        return Err(ShellError::window_scope());
    }
    let target = validate_external_url(&url)?;
    std::process::Command::new("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(&target)
        .spawn()
        .map_err(|_| ShellError::open_failed())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_external_url;

    #[test]
    fn 接受公开网页链接() {
        assert_eq!(
            validate_external_url("https://www.zhihu.com/question/1/answer/2").unwrap(),
            "https://www.zhihu.com/question/1/answer/2"
        );
        assert!(validate_external_url("  http://example.com/a?b=1  ").is_ok());
    }

    #[test]
    fn 拒绝非网页链接与可疑输入() {
        for bad in [
            "",
            "   ",
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "C:\\Windows\\System32\\calc.exe",
            "https://",
            "https://localhost",
            "https://user@evil.com",
            "https://example.com/a b",
            "https://example.com/\nline",
        ] {
            assert!(validate_external_url(bad).is_err(), "应当拒绝：{bad}");
        }
    }

    #[test]
    fn 超长链接被拒绝() {
        let long = format!("https://example.com/{}", "a".repeat(2100));
        assert!(validate_external_url(&long).is_err());
    }
}
