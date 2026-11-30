//! 任务状态机与事件序号。
//!
//! 对应 PRD 9.1 / FR-04 / FR-09 / FR-12：
//! - PREFLIGHT 失败不得直接进入执行
//! - WAITING_APPROVAL 拒绝后不得继续该步骤
//! - 允许 RUNNING → WAITING_APPROVAL → RUNNING
//! - 事件按 task_id + attempt_id + sequence 去重；终态忽略迟到事件
//! - 升级用固定幂等键：同一键只创建一个 task_id

use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskState {
    Draft,
    Preflight,
    WaitingApproval,
    Running,
    Succeeded,
    Failed,
    Cancelling,
    Cancelled,
    Interrupted,
}

impl TaskState {
    pub fn label(&self) -> &'static str {
        use TaskState::*;
        match self {
            Draft => "DRAFT",
            Preflight => "PREFLIGHT",
            WaitingApproval => "WAITING_APPROVAL",
            Running => "RUNNING",
            Succeeded => "SUCCEEDED",
            Failed => "FAILED",
            Cancelling => "CANCELLING",
            Cancelled => "CANCELLED",
            Interrupted => "INTERRUPTED",
        }
    }
    pub fn is_terminal(&self) -> bool {
        use TaskState::*;
        matches!(self, Succeeded | Failed | Cancelled | Interrupted)
    }
}

#[derive(Debug, Clone)]
pub struct Event {
    pub event_id: String,
    pub task_id: String,
    pub attempt_id: u32,
    pub sequence: u64,
    pub kind: String,
    pub payload: String,
}

#[derive(Debug)]
pub struct Task {
    pub task_id: String,
    pub attempt_id: u32,
    pub state: TaskState,
    pub events: Vec<Event>,
    seen_event_ids: Vec<String>,
    pub max_sequence: u64,
    /// 已完成的工具调用：只作历史证据，不得重放
    pub completed_tools: Vec<String>,
}

impl Task {
    pub fn new(task_id: &str) -> Self {
        Task {
            task_id: task_id.into(),
            attempt_id: 1,
            state: TaskState::Draft,
            events: vec![],
            seen_event_ids: vec![],
            max_sequence: 0,
            completed_tools: vec![],
        }
    }

    /// 合法转换表。非法转换一律拒绝，不静默修正。
    pub fn can_transition(&self, to: TaskState) -> bool {
        use TaskState::*;
        if self.state.is_terminal() {
            // 终态只允许通过新 attempt 重开，不允许原地迁移
            return false;
        }
        match (self.state, to) {
            (Draft, Preflight) => true,
            (Draft, Cancelling) => true,
            (Preflight, WaitingApproval) => true,
            (Preflight, Running) => true,
            (Preflight, Failed) => true,
            (Preflight, Draft) => true,
            (Preflight, Cancelling) => true,
            (WaitingApproval, Running) => true,
            (WaitingApproval, Failed) => true,
            // 拒绝授权后回到 PREFLIGHT，必须重新预检，不得继续该步骤
            (WaitingApproval, Preflight) => true,
            (WaitingApproval, Cancelling) => true,
            (Running, WaitingApproval) => true,
            (Running, Succeeded) => true,
            (Running, Failed) => true,
            (Running, Cancelling) => true,
            (Cancelling, Cancelled) => true,
            // 取消超时且副作用未知
            (Cancelling, Interrupted) => true,
            (Cancelling, Failed) => true,
            _ => false,
        }
    }

    pub fn transition(&mut self, to: TaskState) -> Result<(), String> {
        if !self.can_transition(to) {
            return Err(format!(
                "非法状态转换 {} → {}",
                self.state.label(),
                to.label()
            ));
        }
        self.state = to;
        Ok(())
    }

    /// 重试：创建新 attempt，关联原任务，不继承旧授权。
    pub fn retry(&mut self) {
        self.attempt_id += 1;
        self.state = TaskState::Draft;
    }

    /// 应用事件。返回 false 表示事件被去重或按终态忽略。
    pub fn apply_event(&mut self, e: Event) -> bool {
        if self.seen_event_ids.contains(&e.event_id) {
            return false;
        }
        // 终态忽略迟到的成功或进度事件
        if self.state.is_terminal() && e.kind != "note" {
            self.seen_event_ids.push(e.event_id);
            return false;
        }
        // 乱序保护：旧序号事件不覆盖新状态
        if e.sequence <= self.max_sequence {
            self.seen_event_ids.push(e.event_id);
            return false;
        }
        self.max_sequence = e.sequence;
        self.seen_event_ids.push(e.event_id.clone());
        if e.kind == "tool_finished" {
            self.completed_tools.push(e.payload.clone());
        }
        self.events.push(e);
        true
    }
}

/// 会话：负责幂等升级。同一幂等键只产生一个 task_id。
pub struct Session {
    pub session_id: String,
    upgrades: BTreeMap<String, String>,
    pub tasks: BTreeMap<String, Task>,
    next_task: u32,
}

impl Session {
    pub fn new(session_id: &str) -> Self {
        Session {
            session_id: session_id.into(),
            upgrades: BTreeMap::new(),
            tasks: BTreeMap::new(),
            next_task: 0,
        }
    }

    /// 轻聊升级深度任务：固定幂等键，重复点击不产生第二个任务。
    pub fn escalate(&mut self, idempotency_key: &str) -> String {
        if let Some(existing) = self.upgrades.get(idempotency_key) {
            return existing.clone();
        }
        self.next_task += 1;
        let tid = format!("t-{:04x}", crate::scene::fnv1a64(
            format!("{}:{}", self.session_id, self.next_task).as_bytes()
        ) & 0xffff);
        self.upgrades.insert(idempotency_key.into(), tid.clone());
        self.tasks.insert(tid.clone(), Task::new(&tid));
        tid
    }

    pub fn task_count(&self) -> usize {
        self.tasks.len()
    }

    pub fn get(&mut self, tid: &str) -> Option<&mut Task> {
        self.tasks.get_mut(tid)
    }
}

/// 有效能力：权限的唯一执行依据。
/// 对应 FR-14：permissions 仅用于展示，effective_capabilities 才是执行依据。
#[derive(Debug, Clone, Default)]
pub struct Capabilities {
    granted: Vec<String>,
}

impl Capabilities {
    pub fn empty() -> Self {
        Capabilities { granted: vec![] }
    }
    pub fn grant(&mut self, k: &str) {
        if !self.granted.contains(&k.to_string()) {
            self.granted.push(k.into());
        }
    }
    pub fn revoke(&mut self, k: &str) {
        self.granted.retain(|g| g != k);
    }
    pub fn allows(&self, k: &str) -> bool {
        self.granted.iter().any(|g| g == k)
    }
    pub fn list(&self) -> &[String] {
        &self.granted
    }
    /// 收藏：不授予任何权限。
    pub fn on_favorite(&self) -> usize {
        self.granted.len()
    }
}
