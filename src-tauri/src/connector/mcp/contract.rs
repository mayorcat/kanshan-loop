/// MCP 宿主对外暴露的稳定错误与不可信输出 DTO。

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
pub struct McpError {
    pub code: &'static str,
    pub message: String,
}

impl McpError {
    pub fn new(code: &'static str, message: &str) -> Self {
        Self {
            code,
            message: message.to_string(),
        }
    }
}

#[derive(Debug, Clone, Copy, serde::Serialize, PartialEq, Eq)]
pub enum ToolSafety {
    ReadOnly,
    Write,
}

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
pub struct ToolView {
    pub name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub input_schema: serde_json::Value,
    pub output_schema: Option<serde_json::Value>,
    pub destructive_hint: bool,
    pub safety: ToolSafety,
}

#[derive(Debug, Clone, serde::Serialize, PartialEq)]
pub struct ToolCallOutput {
    pub server_id: String,
    pub tool: String,
    pub fetched_at_ms: u64,
    pub content_text: String,
    pub structured_content: Option<serde_json::Value>,
    pub is_error: bool,
}
