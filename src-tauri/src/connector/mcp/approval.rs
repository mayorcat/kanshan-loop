use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use super::contract::McpError;

const APPROVAL_TTL_MS: u64 = 60_000;

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
pub struct ApprovalTicket {
    pub operation_id: String,
    pub server_id: String,
    pub tool: String,
    pub args_digest: String,
    pub expires_at_ms: u64,
    pub summary: String,
}

struct StoredApproval {
    server_id: String,
    tool: String,
    args_digest: String,
    expires_at_ms: u64,
}

pub struct ApprovalStore {
    approvals: Mutex<HashMap<String, StoredApproval>>,
    next_operation_id: AtomicU64,
    ttl_ms: u64,
}

impl ApprovalStore {
    pub fn new() -> Self {
        Self::with_ttl(Duration::from_millis(APPROVAL_TTL_MS))
    }

    pub fn with_ttl(ttl: Duration) -> Self {
        Self {
            approvals: Mutex::new(HashMap::new()),
            next_operation_id: AtomicU64::new(1),
            ttl_ms: u64::try_from(ttl.as_millis()).unwrap_or(u64::MAX),
        }
    }

    pub fn prepare(
        &self,
        server_id: &str,
        tool: &str,
        args: Map<String, Value>,
        now_ms: u64,
    ) -> Result<ApprovalTicket, McpError> {
        let args_digest = digest_args(&args)?;
        let expires_at_ms = now_ms
            .checked_add(self.ttl_ms)
            .ok_or_else(|| McpError::new("APPROVAL_EXPIRED", "授权有效期无效"))?;
        let operation_id = format!(
            "mcp-op-{}",
            self.next_operation_id.fetch_add(1, Ordering::Relaxed)
        );
        let approval = StoredApproval {
            server_id: server_id.to_string(),
            tool: tool.to_string(),
            args_digest: args_digest.clone(),
            expires_at_ms,
        };
        self.approvals
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "授权状态不可用"))?
            .insert(operation_id.clone(), approval);

        Ok(ApprovalTicket {
            operation_id,
            server_id: server_id.to_string(),
            tool: tool.to_string(),
            args_digest,
            expires_at_ms,
            summary: format!("{tool} · {} 个参数", args.len()),
        })
    }

    pub fn consume(
        &self,
        ticket: &ApprovalTicket,
        args: Map<String, Value>,
        now_ms: u64,
    ) -> Result<(), McpError> {
        let args_digest = digest_args(&args)?;
        let mut approvals = self
            .approvals
            .lock()
            .map_err(|_| McpError::new("INTERNAL", "授权状态不可用"))?;
        let Some(stored) = approvals.get(&ticket.operation_id) else {
            return Err(McpError::new("OPERATION_REPLAYED", "授权不存在或已使用"));
        };
        if now_ms >= stored.expires_at_ms {
            approvals.remove(&ticket.operation_id);
            return Err(McpError::new("APPROVAL_EXPIRED", "写操作授权已过期"));
        }
        if stored.server_id != ticket.server_id
            || stored.tool != ticket.tool
            || stored.args_digest != args_digest
            || ticket.args_digest != args_digest
        {
            return Err(McpError::new("ARGS_CHANGED", "授权后参数已变化"));
        }
        approvals.remove(&ticket.operation_id);
        Ok(())
    }
}

fn digest_args(args: &Map<String, Value>) -> Result<String, McpError> {
    let bytes = serde_json::to_vec(args)
        .map_err(|_| McpError::new("INVALID_ARGS", "工具参数无法序列化"))?;
    let digest = Sha256::digest(bytes);
    Ok(digest.iter().map(|byte| format!("{byte:02x}")).collect())
}
