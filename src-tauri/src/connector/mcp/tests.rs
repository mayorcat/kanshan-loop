use super::approval::ApprovalStore;
use super::config::{load_config, McpConfig, McpServerConfig};
use super::host::McpHost;
use serde_json::json;
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;

fn args() -> serde_json::Map<String, serde_json::Value> {
    json!({"value": "x"}).as_object().unwrap().clone()
}

#[test]
fn ticket_is_single_use_and_detects_argument_changes() {
    let store = ApprovalStore::new();
    let ticket = store.prepare("mock", "write_scene", args(), 0).unwrap();
    assert_eq!(ticket.expires_at_ms, 60_000);
    assert!(store.consume(&ticket, args(), 1).is_ok());
    let replay = store.consume(&ticket, args(), 2).unwrap_err();
    assert_eq!(replay.code, "OPERATION_REPLAYED");

    let ticket = store.prepare("mock", "write_scene", args(), 0).unwrap();
    let changed = json!({"value": "y"}).as_object().unwrap().clone();
    assert_eq!(
        store.consume(&ticket, changed, 1).unwrap_err().code,
        "ARGS_CHANGED"
    );
}

#[test]
fn expired_ticket_is_rejected() {
    let store = ApprovalStore::new();
    let ticket = store.prepare("mock", "write_scene", args(), 0).unwrap();
    assert_eq!(
        store.consume(&ticket, args(), 60_001).unwrap_err().code,
        "APPROVAL_EXPIRED"
    );
}

fn temp_path(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("kanshan-mcp-{}-{label}.json", std::process::id()))
}

fn mock_server() -> McpServerConfig {
    let script = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/connector/mcp/tests/mock_server.mjs"
    );
    McpServerConfig {
        id: "mock".into(),
        name: "Mock MCP".into(),
        command: "node".into(),
        args: vec![script.to_string()],
        env: BTreeMap::new(),
        enabled: false,
        allowed_tools: vec![],
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn enabling_lists_tools_and_whitelist_rejects_unknown_tools() {
    let host = McpHost::new(
        McpConfig {
            servers: vec![mock_server()],
        },
        None,
        Duration::from_millis(500),
        Duration::from_secs(60),
    );
    host.enable("mock").await.unwrap();
    let tools = host.list_tools("mock").await.unwrap();
    assert_eq!(tools.len(), 6);
    assert!(host.list_servers()[0].enabled);
    assert_eq!(host.list_servers()[0].tool_count, 6);
    assert_eq!(
        host.set_allowed_tools("mock", vec!["ghost".into()])
            .await
            .unwrap_err()
            .code,
        "UNKNOWN_TOOL"
    );
    host.disable("mock").await.unwrap();
    assert!(!host.list_servers()[0].enabled);
    assert_eq!(host.list_servers()[0].tool_count, 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn missing_executable_is_reported_and_stays_disconnected() {
    let mut broken = mock_server();
    broken.id = "broken".into();
    broken.command = "kanshan-command-that-does-not-exist".into();
    let host = McpHost::new(
        McpConfig {
            servers: vec![broken],
        },
        None,
        Duration::from_millis(500),
        Duration::from_secs(60),
    );
    assert_eq!(host.enable("broken").await.unwrap_err().code, "UPSTREAM");
    assert!(!host.list_servers()[0].enabled);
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
    fs::write(
        &path,
        r#"{"servers":[{
      "id":"mock","name":"Mock","command":"node","args":["mock.mjs"],
      "env":{"MOCK_MODE":"normal"},"enabled":false,"allowed_tools":[]
    }]}"#,
    )
    .unwrap();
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
