mod client;
mod config;
mod keyring_store;
mod settings;
mod sse;

pub mod commands;

#[cfg(test)]
mod tests;

pub use client::{ModelClient, ModelMessage, StreamEvent, SYSTEM_PROMPT};
pub use config::{ModelConfig, ModelConfigView};
pub use settings::ModelSettings;
