use std::net::SocketAddr;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::client::{ModelClient, ModelMessage, StreamEvent};
use super::config::{normalize_base_url, ModelConfig};

async fn spawn_server(
    status_line: &'static str,
    content_type: &'static str,
    body: &'static str,
    delay: Option<Duration>,
) -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buffer = [0u8; 16384];
        let _ = socket.read(&mut buffer).await;
        if let Some(delay) = delay {
            tokio::time::sleep(delay).await;
        }
        let response = format!(
            "HTTP/1.1 {status_line}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = socket.write_all(response.as_bytes()).await;
        let _ = socket.shutdown().await;
    });
    addr
}

fn config_for(addr: SocketAddr) -> ModelConfig {
    ModelConfig {
        base_url: normalize_base_url(&format!("http://{addr}/v1")).unwrap(),
        model: "test-model".to_string(),
        updated_at: None,
    }
}

#[tokio::test]
async fn streams_delta_and_done() {
    let body = "data: {\"choices\":[{\"delta\":{\"content\":\"你\"}}]}\n\ndata: [DONE]\n\n";
    let addr = spawn_server("200 OK", "text/event-stream", body, None).await;
    let client = ModelClient::with_timeout(Duration::from_secs(2)).unwrap();
    let mut text = String::new();
    let mut done = false;
    client
        .stream_chat(
            &config_for(addr),
            Some("secret-key"),
            vec![ModelMessage::user("你好")],
            None,
            |event| match event {
                StreamEvent::Delta(delta) => text.push_str(&delta),
                StreamEvent::Done => done = true,
            },
        )
        .await
        .unwrap();
    assert_eq!(text, "你");
    assert!(done);
}

#[tokio::test]
async fn maps_auth_failure_without_leaking_key() {
    let addr = spawn_server("401 Unauthorized", "text/plain", "", None).await;
    let client = ModelClient::with_timeout(Duration::from_secs(2)).unwrap();
    let error = client
        .stream_chat(
            &config_for(addr),
            Some("secret-key"),
            vec![ModelMessage::user("hi")],
            None,
            |_| {},
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, "MODEL_CONFIG_INVALID");
    assert!(!error.message.contains("secret-key"));
}

#[tokio::test]
async fn maps_server_error() {
    let addr = spawn_server("500 Internal Server Error", "text/plain", "", None).await;
    let client = ModelClient::with_timeout(Duration::from_secs(2)).unwrap();
    let error = client
        .stream_chat(
            &config_for(addr),
            Some("secret-key"),
            vec![ModelMessage::user("hi")],
            None,
            |_| {},
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, "MODEL_HTTP");
}

#[tokio::test]
async fn maps_bad_stream() {
    let addr = spawn_server(
        "200 OK",
        "text/event-stream",
        "data: not-json\n\n",
        None,
    )
    .await;
    let client = ModelClient::with_timeout(Duration::from_secs(2)).unwrap();
    let error = client
        .stream_chat(
            &config_for(addr),
            None,
            vec![ModelMessage::user("hi")],
            None,
            |_| {},
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, "MODEL_UPSTREAM");
}

#[tokio::test]
async fn times_out_slow_server() {
    let addr = spawn_server(
        "200 OK",
        "text/event-stream",
        "data: [DONE]\n\n",
        Some(Duration::from_millis(200)),
    )
    .await;
    let client = ModelClient::with_timeout(Duration::from_millis(50)).unwrap();
    let error = client
        .stream_chat(
            &config_for(addr),
            None,
            vec![ModelMessage::user("hi")],
            None,
            |_| {},
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, "MODEL_TIMEOUT");
}

#[tokio::test]
async fn reports_unreachable_server() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    drop(listener);
    let client = ModelClient::with_timeout(Duration::from_secs(1)).unwrap();
    let error = client
        .stream_chat(
            &config_for(addr),
            None,
            vec![ModelMessage::user("hi")],
            None,
            |_| {},
        )
        .await
        .unwrap_err();
    assert!(matches!(error.code.as_str(), "MODEL_NETWORK" | "MODEL_TIMEOUT"));
}

#[tokio::test]
async fn test_connection_reports_success() {
    let body = "data: {\"choices\":[{\"delta\":{\"content\":\"ok\"}}]}\n\ndata: [DONE]\n\n";
    let addr = spawn_server("200 OK", "text/event-stream", body, None).await;
    let client = ModelClient::with_timeout(Duration::from_secs(2)).unwrap();
    client
        .test_connection(&config_for(addr), Some("secret-key"))
        .await
        .unwrap();
}
