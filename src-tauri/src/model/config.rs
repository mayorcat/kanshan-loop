use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

const MAX_BASE_URL_LEN: usize = 2048;
const MAX_MODEL_NAME_LEN: usize = 200;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelConfig {
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelConfigView {
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub keyring_available: bool,
    pub configured: bool,
}

impl ModelConfig {
    pub fn is_configured(&self) -> bool {
        !self.base_url.is_empty() && !self.model.is_empty()
    }

    pub fn view(&self, has_api_key: bool, keyring_available: bool) -> ModelConfigView {
        ModelConfigView {
            base_url: self.base_url.clone(),
            model: self.model.clone(),
            has_api_key,
            keyring_available,
            configured: self.is_configured(),
        }
    }
}

pub fn default_config_path() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|appdata| {
        PathBuf::from(appdata)
            .join("KanshanCompanion")
            .join("model.json")
    })
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::new("MODEL_CONFIG_INVALID", message)
}

fn is_loopback_host(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost")
        || host == "127.0.0.1"
        || host == "[::1]"
        || host == "::1"
}

pub fn normalize_base_url(input: &str) -> AppResult<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(invalid("服务地址不能为空"));
    }
    if trimmed.len() > MAX_BASE_URL_LEN {
        return Err(invalid("服务地址过长"));
    }

    let mut url = reqwest::Url::parse(trimmed).map_err(|_| invalid("服务地址格式无效"))?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err(invalid("服务地址不能包含用户名或密码"));
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err(invalid("服务地址不能包含查询参数或片段"));
    }
    match url.scheme() {
        "https" => {}
        "http" => {
            if !is_loopback_host(url.host_str().unwrap_or_default()) {
                return Err(invalid("远程服务地址必须使用 HTTPS；HTTP 仅允许本机"));
            }
        }
        _ => return Err(invalid("服务地址必须使用 HTTPS 或本机 HTTP")),
    }
    if url.host_str().map(|host| host.is_empty()).unwrap_or(true) {
        return Err(invalid("服务地址缺少主机名"));
    }

    let mut path = url.path().trim_end_matches('/').to_string();
    if path.is_empty() {
        path.push_str("/v1");
    }
    if !path.ends_with("/chat/completions") {
        path.push_str("/chat/completions");
    }
    url.set_path(&path);
    url.set_query(None);
    url.set_fragment(None);
    url.set_username("")
        .map_err(|_| invalid("服务地址格式无效"))?;
    url.set_password(None)
        .map_err(|_| invalid("服务地址格式无效"))?;

    Ok(url.as_str().trim_end_matches('/').to_string())
}

pub fn normalize_model_name(input: &str) -> AppResult<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(invalid("模型名不能为空"));
    }
    if trimmed.chars().count() > MAX_MODEL_NAME_LEN {
        return Err(invalid("模型名过长"));
    }
    if trimmed.chars().any(char::is_control) {
        return Err(invalid("模型名包含不可见控制字符"));
    }
    Ok(trimmed.to_string())
}

pub fn load_config(path: &Path) -> ModelConfig {
    let Ok(text) = std::fs::read_to_string(path) else {
        return ModelConfig::default();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

pub fn save_config(path: &Path, config: &ModelConfig) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|_| invalid("无法创建模型配置目录"))?;
    }
    let text = serde_json::to_string_pretty(config)
        .map_err(|_| invalid("模型配置序列化失败"))?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text).map_err(|_| invalid("无法写入模型配置"))?;
    if path.exists() {
        std::fs::remove_file(path).map_err(|_| invalid("无法替换模型配置"))?;
    }
    std::fs::rename(&temp, path).map_err(|_| invalid("无法保存模型配置"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_https_base_and_appends_endpoint() {
        assert_eq!(
            normalize_base_url("https://api.openai.com/v1").unwrap(),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            normalize_base_url("https://api.openai.com").unwrap(),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            normalize_base_url("https://api.openai.com/v1/chat/completions").unwrap(),
            "https://api.openai.com/v1/chat/completions"
        );
    }

    #[test]
    fn normalizes_local_http() {
        assert_eq!(
            normalize_base_url("http://127.0.0.1:11434").unwrap(),
            "http://127.0.0.1:11434/v1/chat/completions"
        );
        assert_eq!(
            normalize_base_url("http://localhost:1234/v1").unwrap(),
            "http://localhost:1234/v1/chat/completions"
        );
        assert_eq!(
            normalize_base_url("http://[::1]:1234/v1").unwrap(),
            "http://[::1]:1234/v1/chat/completions"
        );
    }

    #[test]
    fn rejects_remote_http_and_credentials() {
        assert!(normalize_base_url("http://example.com/v1").is_err());
        assert!(normalize_base_url("ftp://example.com/v1").is_err());
        assert!(normalize_base_url("https://user:pass@example.com/v1").is_err());
        assert!(normalize_base_url("https://example.com/v1?x=1").is_err());
        assert!(normalize_base_url("https://example.com/v1#x").is_err());
        assert!(normalize_base_url("").is_err());
    }

    #[test]
    fn keeps_custom_path_and_appends_endpoint() {
        assert_eq!(
            normalize_base_url("https://example.com/custom").unwrap(),
            "https://example.com/custom/chat/completions"
        );
        assert_eq!(
            normalize_base_url("https://example.com/custom/chat/completions/").unwrap(),
            "https://example.com/custom/chat/completions"
        );
    }

    #[test]
    fn validates_model_name() {
        assert_eq!(normalize_model_name("  gpt-4o-mini  ").unwrap(), "gpt-4o-mini");
        assert!(normalize_model_name("").is_err());
        assert!(normalize_model_name("bad\nname").is_err());
    }

    #[test]
    fn save_and_load_config_roundtrip() {
        let path = std::env::temp_dir().join(format!(
            "kanshan-model-test-{}-{}.json",
            std::process::id(),
            1
        ));
        let _ = std::fs::remove_file(&path);
        let config = ModelConfig {
            base_url: "https://example.com/v1/chat/completions".to_string(),
            model: "test-model".to_string(),
            updated_at: Some("1".to_string()),
        };
        save_config(&path, &config).unwrap();
        assert_eq!(load_config(&path), config);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("api_key"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn corrupt_config_falls_back_to_default() {
        let path = std::env::temp_dir().join(format!(
            "kanshan-model-test-{}-{}.json",
            std::process::id(),
            2
        ));
        std::fs::write(&path, "{not-json").unwrap();
        assert_eq!(load_config(&path), ModelConfig::default());
        let _ = std::fs::remove_file(&path);
    }
}
