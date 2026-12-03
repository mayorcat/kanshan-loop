use serde::{Deserialize, Serialize};

use crate::model::ModelConfigView;

pub const MAIN_SESSION: &str = "main";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub message_id: String,
    pub session_id: String,
    pub client_message_id: Option<String>,
    pub role: String,
    pub text: String,
    pub status: String,
    pub error_code: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatSnapshot {
    pub session_id: String,
    pub messages: Vec<ChatMessage>,
    pub model: ModelConfigView,
    pub seq: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessageEvent {
    pub session_id: String,
    pub seq: u64,
    pub message: ChatMessage,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatStatusEvent {
    pub session_id: String,
    pub status: String,
    pub message_id: Option<String>,
    pub error_code: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_camel_case_contract() {
        let message = ChatMessage {
            message_id: "m1".to_string(),
            session_id: MAIN_SESSION.to_string(),
            client_message_id: Some("c1".to_string()),
            role: "user".to_string(),
            text: "hi".to_string(),
            status: "done".to_string(),
            error_code: None,
            created_at: "1".to_string(),
        };
        let value = serde_json::to_value(message).unwrap();
        assert_eq!(value["messageId"], "m1");
        assert_eq!(value["clientMessageId"], "c1");
        assert!(value["errorCode"].is_null());
    }
}
