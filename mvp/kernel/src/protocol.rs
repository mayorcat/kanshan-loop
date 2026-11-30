//! 连接器协议：方法白名单 + 严格 Schema + 配对令牌。
//!
//! 对应 PRD FR-19 / 03 §11.2：
//! - 方法仅允许四个固定类型，其余一律拒绝（不存在通用 bpy 转发）
//! - Schema 默认拒绝、未知字段拒绝
//! - 对象以不透明名称传递，绝不拼接 Python
//! - 令牌不进入日志、模块包与模型上下文

use crate::json::{self, Json};
use crate::scene::{fnv1a64, Scene, SceneDiff};

pub const PROTOCOL_VERSION: &str = "1.0";

/// 唯一允许的四个方法。任何不在此列表中的方法名直接拒绝。
pub const METHOD_WHITELIST: [&str; 5] = [
    "pair",
    "get_scene_summary",
    "preview_duplicate_linear",
    "apply_duplicate_linear",
    "apply_undo_duplicate",
];

/// 参数边界（FR-20：参数越界必须拒绝并说明允许范围）
pub const MAX_COUNT: i64 = 64;
pub const MIN_COUNT: i64 = 1;
pub const MAX_SPACING: f64 = 1000.0;
pub const MIN_SPACING: f64 = 0.001;
pub const ALLOWED_AXES: [&str; 3] = ["X", "Y", "Z"];
/// 请求体长度上限，防御超长输入
pub const MAX_REQUEST_BYTES: usize = 8 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub enum Denial {
    /// 方法不在白名单：含任意脚本、通用接口转发
    MethodNotAllowed(String),
    UnknownField { method: String, field: String },
    MissingField { method: String, field: String },
    BadType { field: String, expected: String },
    OutOfRange { field: String, allowed: String },
    NotPaired,
    BadToken,
    BadOrigin(String),
    ProtocolMismatch(String),
    RequestTooLarge(usize),
    /// 预览已失效（场景在确认前发生变化）
    StalePreview { expected: String, actual: String },
    /// 幂等：同一 operation_id 已执行过
    DuplicateOperation(String),
    /// 恢复前置条件不满足
    RecoveryConditionFailed(String),
    Internal(String),
}

impl Denial {
    pub fn code(&self) -> &'static str {
        match self {
            Denial::MethodNotAllowed(_) => "METHOD_NOT_ALLOWED",
            Denial::UnknownField { .. } => "UNKNOWN_FIELD_REJECTED",
            Denial::MissingField { .. } => "MISSING_FIELD",
            Denial::BadType { .. } => "BAD_TYPE",
            Denial::OutOfRange { .. } => "OUT_OF_RANGE",
            Denial::NotPaired => "NOT_PAIRED",
            Denial::BadToken => "BAD_TOKEN",
            Denial::BadOrigin(_) => "BAD_ORIGIN",
            Denial::ProtocolMismatch(_) => "PROTOCOL_MISMATCH",
            Denial::RequestTooLarge(_) => "REQUEST_TOO_LARGE",
            Denial::StalePreview { .. } => "STALE_PREVIEW",
            Denial::DuplicateOperation(_) => "DUPLICATE_OPERATION",
            Denial::RecoveryConditionFailed(_) => "RECOVERY_CONDITION_FAILED",
            Denial::Internal(_) => "INTERNAL",
        }
    }

    pub fn message(&self) -> String {
        match self {
            Denial::MethodNotAllowed(m) => format!(
                "方法 {:?} 不在白名单内。允许的方法：{}。本连接器不提供任意脚本执行或通用接口转发。",
                m,
                METHOD_WHITELIST.join(" / ")
            ),
            Denial::UnknownField { method, field } => {
                format!("{} 收到未知字段 {:?}，按默认拒绝策略整体拒绝。", method, field)
            }
            Denial::MissingField { method, field } => {
                format!("{} 缺少必填字段 {:?}。", method, field)
            }
            Denial::BadType { field, expected } => {
                format!("字段 {:?} 类型错误，应为 {}。", field, expected)
            }
            Denial::OutOfRange { field, allowed } => {
                format!("字段 {:?} 超出允许范围，允许范围：{}。", field, allowed)
            }
            Denial::NotPaired => "插件未完成配对，默认拒绝所有场景访问。".into(),
            Denial::BadToken => "会话令牌无效或已失效。".into(),
            Denial::BadOrigin(o) => format!("拒绝非本机来源 {:?}，仅接受 127.0.0.1。", o),
            Denial::ProtocolMismatch(v) => {
                format!("协议版本 {:?} 不匹配，期望 {}。", v, PROTOCOL_VERSION)
            }
            Denial::RequestTooLarge(n) => {
                format!("请求体 {} 字节超过上限 {} 字节。", n, MAX_REQUEST_BYTES)
            }
            Denial::StalePreview { expected, actual } => format!(
                "预览已失效：预检时场景指纹 {}，当前为 {}。停止写入，必须重新预览。",
                expected, actual
            ),
            Denial::DuplicateOperation(op) => {
                format!("operation_id {:?} 已执行完成，按幂等规则不重复执行写操作。", op)
            }
            Denial::RecoveryConditionFailed(why) => format!(
                "恢复前置条件不满足：{}。不执行删除，改为展示手动恢复差异；不调用全局 Undo。",
                why
            ),
            Denial::Internal(e) => format!("内部错误：{}", e),
        }
    }

    pub fn to_json(&self) -> Json {
        let mut m = Json::obj();
        m.insert("ok".into(), json::b(false));
        m.insert("error_code".into(), json::s(self.code()));
        m.insert("message".into(), json::s(&self.message()));
        Json::Obj(m)
    }
}

/// 请求的字段白名单：按方法逐一声明，未声明即拒绝。
pub fn allowed_fields(method: &str) -> &'static [&'static str] {
    match method {
        "pair" => &["method", "protocol", "pairing_code", "origin"],
        "get_scene_summary" => &["method", "protocol", "token", "origin"],
        "preview_duplicate_linear" => {
            &["method", "protocol", "token", "origin", "axis", "count", "spacing", "target"]
        }
        "apply_duplicate_linear" => &[
            "method",
            "protocol",
            "token",
            "origin",
            "axis",
            "count",
            "spacing",
            "target",
            "operation_id",
            "preview_fingerprint",
        ],
        "apply_undo_duplicate" => &["method", "protocol", "token", "origin", "operation_id"],
        _ => &[],
    }
}

#[derive(Debug, Clone)]
pub struct DuplicateParams {
    pub axis: String,
    pub count: i64,
    pub spacing: f64,
    pub target: String,
}

/// 严格校验：未知字段拒绝 + 类型检查 + 范围检查。
pub fn parse_duplicate_params(method: &str, req: &Json) -> Result<DuplicateParams, Denial> {
    let axis = req
        .get("axis")
        .ok_or(Denial::MissingField {
            method: method.into(),
            field: "axis".into(),
        })?
        .as_str()
        .ok_or(Denial::BadType {
            field: "axis".into(),
            expected: "字符串 X / Y / Z".into(),
        })?
        .to_string();
    if !ALLOWED_AXES.contains(&axis.as_str()) {
        return Err(Denial::OutOfRange {
            field: "axis".into(),
            allowed: "X / Y / Z".into(),
        });
    }

    let count_raw = req.get("count").ok_or(Denial::MissingField {
        method: method.into(),
        field: "count".into(),
    })?;
    let count = count_raw.as_i64().ok_or(Denial::BadType {
        field: "count".into(),
        expected: "整数".into(),
    })?;
    if count < MIN_COUNT || count > MAX_COUNT {
        return Err(Denial::OutOfRange {
            field: "count".into(),
            allowed: format!("{}..={}", MIN_COUNT, MAX_COUNT),
        });
    }

    let spacing = req
        .get("spacing")
        .ok_or(Denial::MissingField {
            method: method.into(),
            field: "spacing".into(),
        })?
        .as_f64()
        .ok_or(Denial::BadType {
            field: "spacing".into(),
            expected: "数字".into(),
        })?;
    if !spacing.is_finite() || spacing.abs() < MIN_SPACING || spacing.abs() > MAX_SPACING {
        return Err(Denial::OutOfRange {
            field: "spacing".into(),
            allowed: format!("绝对值 {}..={}", MIN_SPACING, MAX_SPACING),
        });
    }

    let target = req
        .get("target")
        .ok_or(Denial::MissingField {
            method: method.into(),
            field: "target".into(),
        })?
        .as_str()
        .ok_or(Denial::BadType {
            field: "target".into(),
            expected: "对象名称字符串".into(),
        })?
        .to_string();

    Ok(DuplicateParams {
        axis,
        count,
        spacing,
        target,
    })
}

/// 预览：纯计算，绝不写入场景。
pub fn compute_preview(scene: &Scene, p: &DuplicateParams) -> Result<Preview, Denial> {
    let src = scene.find(&p.target).ok_or(Denial::OutOfRange {
        field: "target".into(),
        allowed: "当前场景中存在的对象名称".into(),
    })?;

    let axis_idx = match p.axis.as_str() {
        "X" => 0,
        "Y" => 1,
        _ => 2,
    };

    let mut planned = Vec::new();
    // count 表示「最终总数」，因此新建 count-1 个复制体，原对象保留
    for i in 1..p.count {
        let mut loc = src.loc;
        loc[axis_idx] += p.spacing * i as f64;
        planned.push(PlannedObject {
            name: format!("{}.dup{:03}", src.name, i),
            loc,
        });
    }
    let span = p.spacing.abs() * (p.count - 1) as f64;

    Ok(Preview {
        source: src.name.clone(),
        axis: p.axis.clone(),
        spacing: p.spacing,
        total_after: p.count,
        new_objects: planned,
        total_span: span,
        scene_fingerprint: scene.fingerprint(),
    })
}

#[derive(Debug, Clone)]
pub struct PlannedObject {
    pub name: String,
    pub loc: [f64; 3],
}

#[derive(Debug, Clone)]
pub struct Preview {
    pub source: String,
    pub axis: String,
    pub spacing: f64,
    pub total_after: i64,
    pub new_objects: Vec<PlannedObject>,
    pub total_span: f64,
    pub scene_fingerprint: String,
}

impl Preview {
    /// 预览摘要哈希：授权时固定，执行时比对，防止「批准 A 执行 B」。
    pub fn digest(&self) -> String {
        let names: Vec<String> = self
            .new_objects
            .iter()
            .map(|o| format!("{}@{:.6},{:.6},{:.6}", o.name, o.loc[0], o.loc[1], o.loc[2]))
            .collect();
        let seed = format!(
            "{}|{}|{:.6}|{}|{}|{}",
            self.source,
            self.axis,
            self.spacing,
            self.total_after,
            names.join(";"),
            self.scene_fingerprint
        );
        format!("{:016x}", fnv1a64(seed.as_bytes()))
    }

    pub fn to_json(&self) -> Json {
        let mut m = Json::obj();
        m.insert("source".into(), json::s(&self.source));
        m.insert("axis".into(), json::s(&self.axis));
        m.insert("spacing".into(), json::n(self.spacing));
        m.insert("total_after".into(), json::n(self.total_after as f64));
        m.insert(
            "new_object_count".into(),
            json::n(self.new_objects.len() as f64),
        );
        m.insert(
            "new_objects".into(),
            Json::Arr(
                self.new_objects
                    .iter()
                    .map(|o| {
                        let mut mm = Json::obj();
                        mm.insert("name".into(), json::s(&o.name));
                        mm.insert(
                            "loc".into(),
                            Json::Arr(o.loc.iter().map(|v| json::n(*v)).collect()),
                        );
                        Json::Obj(mm)
                    })
                    .collect(),
            ),
        );
        m.insert("total_span".into(), json::n(self.total_span));
        m.insert("preserves_source".into(), json::b(true));
        m.insert(
            "scene_fingerprint".into(),
            json::s(&self.scene_fingerprint),
        );
        m.insert("preview_digest".into(), json::s(&self.digest()));
        Json::Obj(m)
    }
}

pub fn diff_matches_preview(preview: &Preview, diff: &SceneDiff) -> bool {
    let mut expect: Vec<String> = preview.new_objects.iter().map(|o| o.name.clone()).collect();
    let mut actual = diff.added.clone();
    expect.sort();
    actual.sort();
    expect == actual && diff.removed.is_empty() && diff.mutated.is_empty()
}

/// 对外暴露的 loopback 判定，供测试与宿主共用同一实现。
pub fn is_loopback_origin_check(o: &str) -> bool {
    crate::host::is_loopback_origin(o)
}
