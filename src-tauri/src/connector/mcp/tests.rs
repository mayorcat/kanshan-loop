use super::config::load_config;
use std::fs;
use std::path::PathBuf;

fn temp_path(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("kanshan-mcp-{}-{label}.json", std::process::id()))
}

#[test]
fn rejects_duplicate_and_invalid_server_config() {
    let path = temp_path("config-invalid");
    fs::write(&path, r#"{"servers":[
      {"id":"dup","name":"A","command":"node","args":[],"env":{},"enabled":false,"allowed_tools":[]},
      {"id":"dup","name":"B","command":"node","args":[],"env":{},"enabled":false,"allowed_tools":[]}
    ]}"#).unwrap();
    let error = load_config(&path).unwrap_err();
    assert_eq!(error.code, "INVALID_CONFIG");
    let _ = fs::remove_file(path);
}

#[test]
fn loads_disabled_server_with_empty_whitelist() {
    let path = temp_path("config-ok");
    fs::write(&path, r#"{"servers":[{
      "id":"mock","name":"Mock","command":"node","args":["mock.mjs"],
      "env":{"MOCK_MODE":"normal"},"enabled":false,"allowed_tools":[]
    }]}"#).unwrap();
    let config = load_config(&path).unwrap();
    assert_eq!(config.servers[0].id, "mock");
    assert!(!config.servers[0].enabled);
    assert!(config.servers[0].allowed_tools.is_empty());
    let _ = fs::remove_file(path);
}

#[test]
fn missing_config_file_is_an_empty_config() {
    let path = temp_path("missing");
    let _ = fs::remove_file(&path);
    let config = load_config(&path).unwrap();
    assert!(config.servers.is_empty());
}
