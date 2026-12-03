#[cfg(test)]
use std::sync::Mutex;

use crate::error::{AppError, AppResult};

pub const KEYRING_SERVICE: &str = "KanshanCompanion";
pub const KEYRING_USER: &str = "model-api-key";

pub trait KeyStore: Send + Sync {
    fn get(&self) -> AppResult<Option<String>>;
    fn set(&self, secret: &str) -> AppResult<()>;
    fn delete(&self) -> AppResult<()>;
}

pub struct KeyringStore;

fn keyring_error() -> AppError {
    AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用")
}

impl KeyStore for KeyringStore {
    fn get(&self) -> AppResult<Option<String>> {
        let entry =
            keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|_| keyring_error())?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(keyring_error()),
        }
    }

    fn set(&self, secret: &str) -> AppResult<()> {
        let entry =
            keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|_| keyring_error())?;
        entry
            .set_password(secret)
            .map_err(|_| keyring_error())
    }

    fn delete(&self) -> AppResult<()> {
        let entry =
            keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|_| keyring_error())?;
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(keyring_error()),
        }
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct MemoryKeyStore {
    secret: Mutex<Option<String>>,
}

#[cfg(test)]
impl KeyStore for MemoryKeyStore {
    fn get(&self) -> AppResult<Option<String>> {
        self.secret
            .lock()
            .map(|guard| guard.clone())
            .map_err(|_| AppError::new("INTERNAL", "测试凭据存储不可用"))
    }

    fn set(&self, secret: &str) -> AppResult<()> {
        self.secret
            .lock()
            .map(|mut guard| {
                *guard = Some(secret.to_string());
            })
            .map_err(|_| AppError::new("INTERNAL", "测试凭据存储不可用"))
    }

    fn delete(&self) -> AppResult<()> {
        self.secret
            .lock()
            .map(|mut guard| {
                *guard = None;
            })
            .map_err(|_| AppError::new("INTERNAL", "测试凭据存储不可用"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_store_roundtrip() {
        let store = MemoryKeyStore::default();
        assert_eq!(store.get().unwrap(), None);
        store.set("secret-value").unwrap();
        assert_eq!(store.get().unwrap(), Some("secret-value".to_string()));
        store.delete().unwrap();
        assert_eq!(store.get().unwrap(), None);
        store.delete().unwrap();
    }
}
