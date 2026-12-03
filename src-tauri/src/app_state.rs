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

    pub fn workbench_unavailable() -> Self {
        Self {
            code: "WORKBENCH_UNAVAILABLE".to_string(),
            message: "工作台窗口暂时不可用".to_string(),
        }
    }

    pub fn bubble_unavailable() -> Self {
        Self {
            code: "BUBBLE_UNAVAILABLE".to_string(),
            message: "轻聊气泡暂时不可用".to_string(),
        }
    }

    pub fn invalid_page() -> Self {
        Self {
            code: "INVALID_PAGE".to_string(),
            message: "目标页面不受支持".to_string(),
        }
    }

    pub fn invalid_link() -> Self {
        Self {
            code: "INVALID_LINK".to_string(),
            message: "这个链接不是可公开访问的网页链接".to_string(),
        }
    }

    pub fn open_failed() -> Self {
        Self {
            code: "OPEN_FAILED".to_string(),
            message: "没能用系统浏览器打开这个链接".to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn size_tiers_use_expected_logical_pixels() {
        assert_eq!(SizeTier::Small.logical_size(), 112.0);
        assert_eq!(SizeTier::Medium.logical_size(), 144.0);
        assert_eq!(SizeTier::Large.logical_size(), 192.0);
    }

    #[test]
    fn default_shell_state_matches_task_card() {
        let state = ShellState::default();
        assert_eq!(state.size_tier, SizeTier::Medium);
        assert!(state.always_on_top);
        assert_eq!(state.placement_mode, PlacementMode::Free);
        assert!(state.visible);
    }

    #[test]
    fn shell_state_serializes_with_camel_case_fields() {
        let state = ShellState::default();
        let value = serde_json::to_value(state).expect("state should serialize");
        assert_eq!(value["sizeTier"], "medium");
        assert_eq!(value["alwaysOnTop"], true);
        assert_eq!(value["placementMode"], "free");
        assert_eq!(value["visible"], true);
    }
}
