//! 看山·共进 MVP 内核库。
//!
//! 验证目标（PRD 11-30 Go/No-Go 阻塞项）：
//! - FR-19 Blender 受限连接器：配对、令牌、方法白名单、拒绝任意脚本
//! - FR-20 线性等间距复制与限定恢复：预览、授权、后置差异校验
//! - FR-09 写操作幂等：持久化 operation_id 在工具侧去重
//! - 9.1  任务状态机：非法转换拒绝、终态忽略迟到事件
//! - FR-14 有效能力：权限的唯一执行依据
//!
//! 零外部依赖，仅标准库，便于在任意网络状态下复现构建。

pub mod host;
pub mod json;
pub mod protocol;
pub mod scene;
pub mod task;
