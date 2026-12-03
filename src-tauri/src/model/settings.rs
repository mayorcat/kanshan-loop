use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::error::{AppError, AppResult};

use super::config::{
    default_config_path, load_config, normalize_base_url, normalize_model_name, save_config,
    ModelConfig, ModelConfigView,
};
use super::keyring_store::{KeyStore, KeyringStore};

pub struct ModelSettings {
    config: Mutex<ModelConfig>,
    key_store: Arc<dyn KeyStore>,
    path: Option<PathBuf>,
}

fn lock_error() -> AppError {
    AppError::new("INTERNAL", "模型配置暂时不可用")
}

fn now_stamp() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_default()
}

impl ModelSettings {
    pub fn new() -> Self {
        Self::with_config_path(Arc::new(KeyringStore), default_config_path())
    }

    pub fn with_config_path(key_store: Arc<dyn KeyStore>, path: Option<PathBuf>) -> Self {
        let config = path.as_deref().map(load_config).unwrap_or_default();
        Self {
            config: Mutex::new(config),
            key_store,
            path,
        }
    }

    pub fn view(&self) -> AppResult<ModelConfigView> {
        let config = self
            .config
            .lock()
            .map_err(|_| lock_error())?
            .clone();
        let (has_api_key, keyring_available) = match self.key_store.get() {
            Ok(Some(_)) => (true, true),
            Ok(None) => (false, true),
            Err(_) => (false, false),
        };
        Ok(config.view(has_api_key, keyring_available))
    }

    pub fn config_snapshot(&self) -> AppResult<ModelConfig> {
        self.config
            .lock()
            .map(|guard| guard.clone())
            .map_err(|_| lock_error())
    }

    pub fn key(&self) -> AppResult<Option<String>> {
        self.key_store.get()
    }

    pub fn save(
        &self,
        base_url: &str,
        model: &str,
        api_key: Option<&str>,
    ) -> AppResult<ModelConfigView> {
        let base_url = normalize_base_url(base_url)?;
        let model = normalize_model_name(model)?;
        if let Some(key) = api_key.filter(|key| !key.trim().is_empty()) {
            self.key_store.set(key.trim())?;
        }
        let config = ModelConfig {
            base_url,
            model,
            updated_at: Some(now_stamp()),
        };
        if let Some(path) = &self.path {
            save_config(path, &config)?;
        }
        *self.config.lock().map_err(|_| lock_error())? = config;
        self.view()
    }

    pub fn clear_key(&self) -> AppResult<ModelConfigView> {
        self.key_store.delete()?;
        self.view()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::keyring_store::MemoryKeyStore;

    #[test]
    fn save_view_and_clear_key_roundtrip() {
        let path = std::env::temp_dir().join(format!(
            "kanshan-model-settings-test-{}.json",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let settings =
            ModelSettings::with_config_path(Arc::new(MemoryKeyStore::default()), Some(path.clone()));
        let view = settings
            .save("https://example.com/v1", "test-model", Some("secret-key"))
            .unwrap();
        assert!(view.configured);
        assert!(view.has_api_key);
        assert!(view.keyring_available);
        assert_eq!(settings.key().unwrap(), Some("secret-key".to_string()));

        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("secret-key"));

        let cleared = settings.clear_key().unwrap();
        assert!(!cleared.has_api_key);
        assert_eq!(cleared.base_url, "https://example.com/v1/chat/completions");
        assert_eq!(cleared.model, "test-model");

        let _ = std::fs::remove_file(&path);
    }
}
