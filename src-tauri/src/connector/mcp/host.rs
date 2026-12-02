use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use rmcp::model::{ClientCapabilities, ClientConfig, Implementation, ProtocolVersion};
use rmcp::service::{ClientCacheConfig, RoleClient, RunningService};
use rmcp::transport::TokioChildProcess;
use rmcp::ServiceExt;

use super::config::{save_config, McpConfig, McpServerConfig};
use super::contract::{McpError, ToolSafety, ToolView};

struct RunningServer {
    client: RunningService<RoleClient, ClientConfig>,
    tools: Vec<ToolView>,
}

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
pub struct ServerStatus {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub tool_count: usize,
}

pub struct McpHost {
    config: Mutex<Vec<McpServerConfig>>,
    config_path: Option<PathBuf>,
    running: tokio::sync::Mutex<HashMap<String, RunningServer>>,
    _call_timeout: Duration,
    _approval_ttl: Duration,
}

impl McpHost {
    pub fn new(
        config: McpConfig,
        config_path: Option<PathBuf>,
        call_timeout: Duration,
        approval_ttl: Duration,
    ) -> Self {
        Self {
            config: Mutex::new(config.servers),
            config_path,
            running: tokio::sync::Mutex::new(HashMap::new()),
            _call_timeout: call_timeout,
            _approval_ttl: approval_ttl,
        }
    }

    pub async fn enable(&self, server_id: &str) -> Result<(), McpError> {
        let server = self.server(server_id)?;
        let mut running = self.running.lock().await;
        if running.contains_key(server_id) {
            return Ok(());
        }

        let mut command = tokio::process::Command::new(&server.command);
        command
            .args(&server.args)
            .envs(&server.env)
            .kill_on_drop(true);
        let transport = TokioChildProcess::new(command)
            .map_err(|_| McpError::new("UPSTREAM", "无法启动本地服务"))?;
        let client_config = ClientConfig::new(
            ClientCapabilities::default(),
            Implementation::new("kanshan-companion", env!("CARGO_PKG_VERSION")),
        )
        .with_protocol_version(ProtocolVersion::LATEST_WITH_INITIALIZE);
        let mut client = client_config
            .serve(transport)
            .await
            .map_err(|_| McpError::new("UPSTREAM", "服务初始化失败"))?;
        client
            .peer()
            .set_response_cache_config(ClientCacheConfig::disabled())
            .await;
        let list = match client.peer().list_tools(None).await {
            Ok(list) => list,
            Err(_) => {
                let _ = client.close().await;
                return Err(McpError::new("UPSTREAM", "无法读取工具清单"));
            }
        };
        let tools = list
            .tools
            .iter()
            .map(|tool| ToolView {
                name: tool.name.to_string(),
                title: tool.title.clone(),
                description: tool.description.as_ref().map(|value| value.to_string()),
                safety: match tool.annotations.as_ref().and_then(|a| a.read_only_hint) {
                    Some(true) => ToolSafety::ReadOnly,
                    _ => ToolSafety::Write,
                },
            })
            .collect();
        running.insert(server_id.to_string(), RunningServer { client, tools });
        drop(running);

        self.set_enabled(server_id, true)?;
        if let Err(error) = self.persist() {
            self.disable(server_id).await?;
            return Err(error);
        }
        Ok(())
    }

    pub async fn disable(&self, server_id: &str) -> Result<(), McpError> {
        self.server(server_id)?;
        let mut server = self.running.lock().await.remove(server_id);
        self.set_enabled(server_id, false)?;
        self.persist()?;
        if let Some(server) = server.as_mut() {
            server
                .client
                .close()
                .await
                .map_err(|_| McpError::new("UPSTREAM", "本地服务清理失败"))?;
        }
        Ok(())
    }

    pub fn list_servers(&self) -> Vec<ServerStatus> {
        let running = self.running.try_lock().ok();
        self.config
            .lock()
            .map(|servers| {
                servers
                    .iter()
                    .map(|server| ServerStatus {
                        id: server.id.clone(),
                        name: server.name.clone(),
                        enabled: server.enabled,
                        tool_count: running
                            .as_ref()
                            .and_then(|all| all.get(&server.id))
                            .map(|server| server.tools.len())
                            .unwrap_or(0),
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    pub async fn list_tools(&self, server_id: &str) -> Result<Vec<ToolView>, McpError> {
        self.require_enabled(server_id)?;
        self.running
            .lock()
            .await
            .get(server_id)
            .map(|server| server.tools.clone())
            .ok_or_else(|| McpError::new("NOT_CONNECTED", "本地服务未连接"))
    }

    pub async fn set_allowed_tools(
        &self,
        server_id: &str,
        tools: Vec<String>,
    ) -> Result<(), McpError> {
        self.require_enabled(server_id)?;
        let known: HashSet<String> = self
            .running
            .lock()
            .await
            .get(server_id)
            .ok_or_else(|| McpError::new("NOT_CONNECTED", "本地服务未连接"))?
            .tools
            .iter()
            .map(|tool| tool.name.clone())
            .collect();
        if tools.iter().any(|tool| !known.contains(tool)) {
            return Err(McpError::new("UNKNOWN_TOOL", "工具未由服务声明"));
        }
        let mut tools = tools;
        tools.sort();
        tools.dedup();
        let previous = {
            let mut servers = self.lock_config()?;
            let server = servers
                .iter_mut()
                .find(|server| server.id == server_id)
                .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))?;
            let previous = server.allowed_tools.clone();
            server.allowed_tools = tools;
            previous
        };
        if let Err(error) = self.persist() {
            self.lock_config()?
                .iter_mut()
                .find(|server| server.id == server_id)
                .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))?
                .allowed_tools = previous;
            return Err(error);
        }
        Ok(())
    }

    fn server(&self, server_id: &str) -> Result<McpServerConfig, McpError> {
        self.lock_config()?
            .iter()
            .find(|server| server.id == server_id)
            .cloned()
            .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))
    }

    fn require_enabled(&self, server_id: &str) -> Result<(), McpError> {
        if self.server(server_id)?.enabled {
            Ok(())
        } else {
            Err(McpError::new("NOT_CONNECTED", "本地服务未连接"))
        }
    }

    fn set_enabled(&self, server_id: &str, enabled: bool) -> Result<(), McpError> {
        self.lock_config()?
            .iter_mut()
            .find(|server| server.id == server_id)
            .ok_or_else(|| McpError::new("UNKNOWN_SERVER", "本地服务不存在"))?
            .enabled = enabled;
        Ok(())
    }

    fn lock_config(&self) -> Result<std::sync::MutexGuard<'_, Vec<McpServerConfig>>, McpError> {
        self.config
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "服务配置状态不可用"))
    }

    fn persist(&self) -> Result<(), McpError> {
        let Some(path) = self.config_path.as_deref() else {
            return Ok(());
        };
        save_config(
            path,
            &McpConfig {
                servers: self.lock_config()?.clone(),
            },
        )
    }
}
