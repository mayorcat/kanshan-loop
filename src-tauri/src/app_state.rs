use serde::{Deserialize, Serialize};

/// 角色显示尺寸的三档逻辑像素值。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SizeTier {
    Small,
    Medium,
    Large,
}

impl SizeTier {
    pub const fn logical_size(self) -> f64 {
        match self {
            Self::Small => 112.0,
            Self::Medium => 144.0,
            Self::Large => 192.0,
        }
    }
}

/// 自由拖动或限制在任务栏上方停靠带。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlacementMode {
    Free,
    Dock,
}

/// T2 期间由 Rust 唯一持有的桌面壳状态。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellState {
    pub size_tier: SizeTier,
    pub always_on_top: bool,
    pub placement_mode: PlacementMode,
    pub visible: bool,
}

impl Default for ShellState {
    fn default() -> Self {
        Self {
            size_tier: SizeTier::Medium,
            always_on_top: true,
            placement_mode: PlacementMode::Free,
            visible: true,
        }
    }
}

/// 命令失败时返回的稳定错误码，不携带本机路径、堆栈或凭证。
#[derive(Debug, Clone, Serialize)]
pub struct ShellError {
    pub code: String,
    pub message: String,
}

impl ShellError {
    pub fn window_scope() -> Self {
        Self {
            code: "WINDOW_SCOPE".to_string(),
            message: "该命令只允许角色窗口调用".to_string(),
        }
    }

    pub fn state_unavailable() -> Self {
        Self {
            code: "STATE_UNAVAILABLE".to_string(),
            message: "角色窗口状态暂时不可用".to_string(),
        }
    }
}
