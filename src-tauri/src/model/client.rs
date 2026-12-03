use std::time::Duration;

use futures_util::StreamExt;

use crate::error::{AppError, AppResult};

use super::config::ModelConfig;
use super::sse::{SseEvent, SseParser};

pub const SYSTEM_PROMPT: &str = "你是「看山」，一个安静、诚实的桌面伙伴。回答简洁，优先给可执行的中文建议；不声称执行过任何本机操作；涉及 Blender 或其他本机任务时，说明当前只能给步骤，不能替他操作；不编造来源、答主、社区数据或已完成状态。";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelMessage {
    pub role: String,
    pub content: String,
}

impl ModelMessage {
    pub fn system(content: impl Into<String>) -> Self {
        Self {
            role: "system".to_string(),
            content: content.into(),
        }
    }

    pub fn user(content: impl Into<String>) -> Self {
        Self {
            role: "user".to_string(),
            content: content.into(),
        }
    }

}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StreamEvent {
    Delta(String),
    Done,
}

pub struct ModelClient {
    client: reqwest::Client,
}

impl ModelClient {
    pub fn new() -> AppResult<Self> {
        Self::with_timeout(Duration::from_secs(60))
    }

    pub fn with_timeout(timeout: Duration) -> AppResult<Self> {
        let client = reqwest::Client::builder()
            .timeout(timeout)
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("KanshanCompanion/0.1")
            .build()
            .map_err(|_| AppError::new("MODEL_NETWORK", "无法初始化模型客户端"))?;
        Ok(Self { client })
    }

    pub async fn stream_chat<F>(
        &self,
        config: &ModelConfig,
        api_key: Option<&str>,
        messages: Vec<ModelMessage>,
        max_tokens: Option<u32>,
        mut on_event: F,
    ) -> AppResult<()>
    where
        F: FnMut(StreamEvent),
    {
        if !config.is_configured() {
            return Err(AppError::new("MODEL_NOT_CONFIGURED", "尚未配置模型服务"));
        }

        let url = endpoint(&config.base_url);
        let mut body = serde_json::json!({
            "model": config.model,
            "stream": true,
            "temperature": 0.4,
            "messages": messages
                .into_iter()
                .map(|message| serde_json::json!({
                    "role": message.role,
                    "content": message.content,
                }))
                .collect::<Vec<_>>(),
        });
        if let Some(max_tokens) = max_tokens {
            body["max_tokens"] = serde_json::json!(max_tokens);
        }

        let mut request = self.client.post(&url).json(&body);
        if let Some(key) = api_key.filter(|key| !key.is_empty()) {
            request = request.bearer_auth(key);
        }
        let response = request.send().await.map_err(map_request_error)?;
        let status = response.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::new(
                "MODEL_CONFIG_INVALID",
                "鉴权失败，请检查服务地址、模型名或密钥",
            ));
        }
        if !status.is_success() {
            return Err(AppError::new(
                "MODEL_HTTP",
                format!("模型服务返回 {}", status.as_u16()),
            ));
        }

        let mut stream = response.bytes_stream();
        let mut parser = SseParser::default();
        let mut content_seen = false;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|_| AppError::new("MODEL_STREAM", "读取模型响应失败"))?;
            for event in parser.push(&chunk) {
                match event {
                    SseEvent::Delta(text) => {
                        content_seen = true;
                        on_event(StreamEvent::Delta(text));
                    }
                    SseEvent::Done => {
                        if !content_seen {
                            return Err(AppError::new("MODEL_STREAM", "模型没有返回内容"));
                        }
                        on_event(StreamEvent::Done);
                        return Ok(());
                    }
                    SseEvent::Error(_) => {
                        return Err(AppError::new(
                            "MODEL_UPSTREAM",
                            "模型服务返回了无法解析的内容",
                        ));
                    }
                }
            }
        }

        for event in parser.finish() {
            match event {
                SseEvent::Delta(text) => {
                    content_seen = true;
                    on_event(StreamEvent::Delta(text));
                }
                SseEvent::Done => {
                    if !content_seen {
                        return Err(AppError::new("MODEL_STREAM", "模型没有返回内容"));
                    }
                    on_event(StreamEvent::Done);
                    return Ok(());
                }
                SseEvent::Error(_) => {
                    return Err(AppError::new(
                        "MODEL_UPSTREAM",
                        "模型服务返回了无法解析的内容",
                    ));
                }
            }
        }

        if content_seen {
            on_event(StreamEvent::Done);
            Ok(())
        } else {
            Err(AppError::new("MODEL_STREAM", "模型没有返回内容"))
        }
    }

    pub async fn test_connection(
        &self,
        config: &ModelConfig,
        api_key: Option<&str>,
    ) -> AppResult<()> {
        let messages = vec![ModelMessage::user("请只回复 ok")];
        let mut seen = false;
        let result = tokio::time::timeout(
            Duration::from_secs(20),
            self.stream_chat(config, api_key, messages, Some(1), |event| {
                if matches!(event, StreamEvent::Delta(_)) {
                    seen = true;
                }
            }),
        )
        .await;

        match result {
            Err(_) => Err(AppError::new("MODEL_TIMEOUT", "连接测试超时")),
            Ok(Err(error)) => Err(error),
            Ok(Ok(())) if seen => Ok(()),
            Ok(Ok(())) => Err(AppError::new("MODEL_STREAM", "模型没有返回可解析内容")),
        }
    }
}

fn endpoint(base_url: &str) -> String {
    let trimmed = base_url.trim_end_matches('/');
    if trimmed.ends_with("/chat/completions") {
        trimmed.to_string()
    } else {
        format!("{trimmed}/chat/completions")
    }
}

fn map_request_error(error: reqwest::Error) -> AppError {
    if error.is_timeout() {
        AppError::new("MODEL_TIMEOUT", "模型请求超时")
    } else if error.is_connect() {
        AppError::new("MODEL_NETWORK", "无法连接模型服务")
    } else {
        AppError::new("MODEL_NETWORK", "模型请求失败")
    }
}
