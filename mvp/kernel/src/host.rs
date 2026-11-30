//! 连接器宿主：配对、会话令牌、operation 幂等账本、限定恢复。
//!
//! 对应 PRD：
//! - FR-19：一次性配对码 → 每会话随机令牌；仅 127.0.0.1；令牌不入日志
//! - FR-09：写请求用持久化 operation_id 在工具侧去重，不靠 UI
//! - FR-20：执行前后取指纹；恢复只删本次复制体；不调用全局 Undo
//! - 9.1：operation 状态 PREPARED / EXECUTING / DONE / UNDO_DONE

use crate::json::{self, Json};
use crate::protocol::*;
use crate::scene::{fnv1a64, Object, Scene};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpState {
    Prepared,
    Executing,
    Done,
    UndoDone,
}

impl OpState {
    pub fn label(&self) -> &'static str {
        match self {
            OpState::Prepared => "PREPARED",
            OpState::Executing => "EXECUTING",
            OpState::Done => "DONE",
            OpState::UndoDone => "UNDO_DONE",
        }
    }
}

#[derive(Debug, Clone)]
pub struct OpRecord {
    pub operation_id: String,
    pub state: OpState,
    pub created_objects: Vec<String>,
    pub fingerprint_before: String,
    pub fingerprint_after: String,
    /// 执行时所属的会话令牌哈希：跨会话不允许恢复
    pub session_tag: String,
    pub preview_digest: String,
}

pub struct Host {
    pub scene: Scene,
    pub paired: bool,
    token: Option<String>,
    pairing_code: String,
    session_seq: u64,
    pub ops: BTreeMap<String, OpRecord>,
    pub log: Vec<String>,
    /// 最近一次预览，用于 stale 检查
    pub last_preview: Option<Preview>,
}

impl Host {
    pub fn new(scene: Scene) -> Self {
        Host {
            scene,
            paired: false,
            token: None,
            pairing_code: "7429".into(),
            session_seq: 0,
            ops: BTreeMap::new(),
            log: Vec::new(),
            last_preview: None,
        }
    }

    pub fn pairing_code(&self) -> &str {
        &self.pairing_code
    }

    /// 日志脱敏：令牌与配对码一律不写入日志（NFR-07）
    fn logln(&mut self, line: &str) {
        let mut safe = line.to_string();
        if let Some(t) = &self.token {
            safe = safe.replace(t.as_str(), "<redacted-token>");
        }
        safe = safe.replace(&self.pairing_code, "<redacted-code>");
        self.log.push(safe);
    }

    fn session_tag(&self) -> String {
        match &self.token {
            Some(t) => format!("{:016x}", fnv1a64(t.as_bytes())),
            None => "none".into(),
        }
    }

    /// 关闭会话：模拟 Blender 重启。令牌失效，跨会话恢复必须被拒绝。
    pub fn end_session(&mut self) {
        self.token = None;
        self.paired = false;
        self.last_preview = None;
        self.logln("session ended (blender restarted)");
    }

    pub fn handle(&mut self, raw: &str) -> Json {
        if raw.len() > MAX_REQUEST_BYTES {
            return Denial::RequestTooLarge(raw.len()).to_json();
        }
        let req = match crate::json::parse(raw) {
            Ok(v) => v,
            Err(e) => return Denial::Internal(format!("JSON 解析失败：{}", e)).to_json(),
        };
        self.dispatch(&req)
    }

    pub fn dispatch(&mut self, req: &Json) -> Json {
        let method = match req.get("method").and_then(|m| m.as_str()) {
            Some(m) => m.to_string(),
            None => {
                return Denial::MissingField {
                    method: "<none>".into(),
                    field: "method".into(),
                }
                .to_json()
            }
        };

        // 1) 方法白名单：第一道闸门
        if !METHOD_WHITELIST.contains(&method.as_str()) {
            self.logln(&format!("DENY method={} reason=not_whitelisted", method));
            return Denial::MethodNotAllowed(method).to_json();
        }

        // 2) 未知字段一律拒绝
        let allowed = allowed_fields(&method);
        for k in req.keys() {
            if !allowed.contains(&k.as_str()) {
                self.logln(&format!("DENY method={} unknown_field={}", method, k));
                return Denial::UnknownField {
                    method,
                    field: k,
                }
                .to_json();
            }
        }

        // 3) 协议版本
        if let Some(v) = req.get("protocol").and_then(|v| v.as_str()) {
            if v != PROTOCOL_VERSION {
                return Denial::ProtocolMismatch(v.into()).to_json();
            }
        } else {
            return Denial::MissingField {
                method,
                field: "protocol".into(),
            }
            .to_json();
        }

        // 4) Origin 校验：拒绝非本机
        if let Some(o) = req.get("origin").and_then(|v| v.as_str()) {
            if !is_loopback_origin(o) {
                self.logln(&format!("DENY origin={}", o));
                return Denial::BadOrigin(o.into()).to_json();
            }
        } else {
            return Denial::MissingField {
                method,
                field: "origin".into(),
            }
            .to_json();
        }

        match method.as_str() {
            "pair" => self.do_pair(req),
            _ => {
                // 5) 令牌校验：其余方法均需已配对 + 有效令牌
                if !self.paired {
                    self.logln(&format!("DENY method={} reason=not_paired", method));
                    return Denial::NotPaired.to_json();
                }
                let tok = req.get("token").and_then(|v| v.as_str()).unwrap_or("");
                if self.token.as_deref() != Some(tok) || tok.is_empty() {
                    self.logln(&format!("DENY method={} reason=bad_token", method));
                    return Denial::BadToken.to_json();
                }
                match method.as_str() {
                    "get_scene_summary" => self.do_summary(),
                    "preview_duplicate_linear" => self.do_preview(req),
                    "apply_duplicate_linear" => self.do_apply(req),
                    "apply_undo_duplicate" => self.do_undo(req),
                    _ => Denial::MethodNotAllowed(method).to_json(),
                }
            }
        }
    }

    fn do_pair(&mut self, req: &Json) -> Json {
        let code = req.get("pairing_code").and_then(|v| v.as_str()).unwrap_or("");
        if code != self.pairing_code {
            self.logln("DENY pair reason=bad_pairing_code");
            return Denial::BadToken.to_json();
        }
        self.session_seq += 1;
        // 每会话随机令牌（MVP 用确定性派生，便于测试复现）
        let t = format!(
            "sess-{:016x}",
            fnv1a64(format!("{}:{}", self.pairing_code, self.session_seq).as_bytes())
        );
        self.token = Some(t.clone());
        self.paired = true;
        self.logln("PAIR ok (token issued)");
        let mut m = Json::obj();
        m.insert("ok".into(), json::b(true));
        m.insert("token".into(), json::s(&t));
        m.insert("protocol".into(), json::s(PROTOCOL_VERSION));
        m.insert(
            "methods".into(),
            Json::Arr(METHOD_WHITELIST.iter().map(|s| json::s(s)).collect()),
        );
        Json::Obj(m)
    }

    fn do_summary(&mut self) -> Json {
        self.logln("CALL get_scene_summary (read-only)");
        let mut m = Json::obj();
        m.insert("ok".into(), json::b(true));
        m.insert("scene".into(), self.scene.summary());
        Json::Obj(m)
    }

    fn do_preview(&mut self, req: &Json) -> Json {
        let p = match parse_duplicate_params("preview_duplicate_linear", req) {
            Ok(p) => p,
            Err(d) => {
                self.logln(&format!("DENY preview {}", d.code()));
                return d.to_json();
            }
        };
        let before = self.scene.fingerprint();
        let pv = match compute_preview(&self.scene, &p) {
            Ok(v) => v,
            Err(d) => return d.to_json(),
        };
        // 只读断言：预览绝不改变场景
        debug_assert_eq!(before, self.scene.fingerprint());
        self.logln(&format!(
            "CALL preview_duplicate_linear axis={} count={} spacing={} (no write)",
            p.axis, p.count, p.spacing
        ));
        self.last_preview = Some(pv.clone());
        let mut m = Json::obj();
        m.insert("ok".into(), json::b(true));
        m.insert("preview".into(), pv.to_json());
        m.insert(
            "requires_approval".into(),
            json::s("blender.write_scene"),
        );
        Json::Obj(m)
    }

    fn do_apply(&mut self, req: &Json) -> Json {
        let p = match parse_duplicate_params("apply_duplicate_linear", req) {
            Ok(p) => p,
            Err(d) => {
                self.logln(&format!("DENY apply {}", d.code()));
                return d.to_json();
            }
        };
        let op_id = match req.get("operation_id").and_then(|v| v.as_str()) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => {
                return Denial::MissingField {
                    method: "apply_duplicate_linear".into(),
                    field: "operation_id".into(),
                }
                .to_json()
            }
        };

        // 幂等：已完成的写操作不重复执行（FR-09）
        if let Some(rec) = self.ops.get(&op_id).cloned() {
            if rec.state == OpState::Done || rec.state == OpState::UndoDone {
                self.logln(&format!("IDEMPOTENT apply op={} state={}", op_id, rec.state.label()));
                let mut m = Json::obj();
                m.insert("ok".into(), json::b(true));
                m.insert("idempotent_replay".into(), json::b(true));
                m.insert("operation_id".into(), json::s(&op_id));
                m.insert("state".into(), json::s(rec.state.label()));
                m.insert(
                    "created_objects".into(),
                    Json::Arr(rec.created_objects.iter().map(|s| json::s(s)).collect()),
                );
                m.insert(
                    "note".into(),
                    json::s("该 operation_id 已执行，未重复写入场景。"),
                );
                return Json::Obj(m);
            }
        }

        let before = self.scene.clone();
        let fp_before = before.fingerprint();

        // 预览摘要比对：防止「批准 A 执行 B」与预览过期
        let expected_digest = match req.get("preview_fingerprint").and_then(|v| v.as_str()) {
            Some(s) => s.to_string(),
            None => {
                return Denial::MissingField {
                    method: "apply_duplicate_linear".into(),
                    field: "preview_fingerprint".into(),
                }
                .to_json()
            }
        };
        let fresh = match compute_preview(&before, &p) {
            Ok(v) => v,
            Err(d) => return d.to_json(),
        };
        if fresh.digest() != expected_digest {
            self.logln("DENY apply STALE_PREVIEW");
            return Denial::StalePreview {
                expected: expected_digest,
                actual: fresh.digest(),
            }
            .to_json();
        }

        // 命名冲突检查：绝不覆盖已有对象
        for o in &fresh.new_objects {
            if before.has(&o.name) {
                return Denial::OutOfRange {
                    field: "target".into(),
                    allowed: format!("目标命名 {} 已存在，拒绝覆盖", o.name),
                }
                .to_json();
            }
        }

        self.ops.insert(
            op_id.clone(),
            OpRecord {
                operation_id: op_id.clone(),
                state: OpState::Executing,
                created_objects: vec![],
                fingerprint_before: fp_before.clone(),
                fingerprint_after: String::new(),
                session_tag: self.session_tag(),
                preview_digest: expected_digest.clone(),
            },
        );

        // 实际写入：结构化参数，绝不拼接 Python
        let src = before.find(&p.target).unwrap().clone();
        let mut created = Vec::new();
        for o in &fresh.new_objects {
            self.scene.objects.push(Object {
                name: o.name.clone(),
                kind: src.kind.clone(),
                loc: o.loc,
                scale: src.scale,
                selected: false,
                created_by_op: Some(op_id.clone()),
            });
            created.push(o.name.clone());
        }

        let fp_after = self.scene.fingerprint();
        let diff = Scene::diff(&before, &self.scene);
        let consistent = diff_matches_preview(&fresh, &diff);

        if !consistent {
            // 差异与预览不一致：报错而非宣告成功
            self.scene = before;
            if let Some(r) = self.ops.get_mut(&op_id) {
                r.state = OpState::Prepared;
            }
            self.logln(&format!("FAIL apply op={} reason=diff_mismatch", op_id));
            let mut m = Denial::Internal("执行差异与预览不一致，已回滚并停止后续写操作。".into())
                .to_json();
            if let Json::Obj(ref mut mm) = m {
                mm.insert("diff".into(), diff.to_json());
            }
            return m;
        }

        if let Some(r) = self.ops.get_mut(&op_id) {
            r.state = OpState::Done;
            r.created_objects = created.clone();
            r.fingerprint_after = fp_after.clone();
        }
        self.logln(&format!(
            "APPLY op={} created={} fp={}->{}",
            op_id,
            created.len(),
            fp_before,
            fp_after
        ));

        let mut m = Json::obj();
        m.insert("ok".into(), json::b(true));
        m.insert("operation_id".into(), json::s(&op_id));
        m.insert("state".into(), json::s(OpState::Done.label()));
        m.insert(
            "created_objects".into(),
            Json::Arr(created.iter().map(|s| json::s(s)).collect()),
        );
        m.insert("diff".into(), diff.to_json());
        m.insert("fingerprint_before".into(), json::s(&fp_before));
        m.insert("fingerprint_after".into(), json::s(&fp_after));
        m.insert("diff_matches_preview".into(), json::b(true));
        m.insert("source_preserved".into(), json::b(self.scene.has(&p.target)));
        Json::Obj(m)
    }

    fn do_undo(&mut self, req: &Json) -> Json {
        let op_id = match req.get("operation_id").and_then(|v| v.as_str()) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => {
                return Denial::MissingField {
                    method: "apply_undo_duplicate".into(),
                    field: "operation_id".into(),
                }
                .to_json()
            }
        };
        let rec = match self.ops.get(&op_id) {
            Some(r) => r.clone(),
            None => {
                return Denial::RecoveryConditionFailed("找不到该操作的日志记录".into()).to_json()
            }
        };
        if rec.state == OpState::UndoDone {
            let mut m = Json::obj();
            m.insert("ok".into(), json::b(true));
            m.insert("idempotent_replay".into(), json::b(true));
            m.insert("state".into(), json::s(OpState::UndoDone.label()));
            return Json::Obj(m);
        }
        if rec.state != OpState::Done {
            return Denial::RecoveryConditionFailed(format!(
                "操作状态为 {}，只有 DONE 才可恢复",
                rec.state.label()
            ))
            .to_json();
        }
        // 条件 1：同一会话
        if rec.session_tag != self.session_tag() {
            return Denial::RecoveryConditionFailed(
                "该操作属于另一个 Blender 会话，跨会话不承诺一键撤销".into(),
            )
            .to_json();
        }
        // 条件 2：复制体与原对象在执行后未发生额外变化
        if self.scene.fingerprint() != rec.fingerprint_after {
            let changed: Vec<String> = self
                .scene
                .objects
                .iter()
                .filter(|o| rec.created_objects.contains(&o.name))
                .map(|o| o.name.clone())
                .collect();
            let mut d = Denial::RecoveryConditionFailed(format!(
                "场景指纹已从 {} 变为 {}，复制体或原对象被再次修改",
                rec.fingerprint_after,
                self.scene.fingerprint()
            ))
            .to_json();
            if let Json::Obj(ref mut mm) = d {
                mm.insert("manual_recovery".into(), json::b(true));
                mm.insert(
                    "candidates".into(),
                    Json::Arr(changed.iter().map(|s| json::s(s)).collect()),
                );
                mm.insert(
                    "hint".into(),
                    json::s("入口应改为「查看手动恢复差异」，不得显示「可一键撤销」。"),
                );
            }
            self.logln(&format!("DENY undo op={} reason=fingerprint_changed", op_id));
            return d;
        }

        // 只删除本次生成的复制体，绝不触碰用户原有对象
        let before = self.scene.clone();
        self.scene
            .objects
            .retain(|o| o.created_by_op.as_deref() != Some(op_id.as_str()));
        let diff = Scene::diff(&before, &self.scene);

        // 后置校验：删除集合必须恰好等于本次创建集合，且无其他改动
        let mut expect = rec.created_objects.clone();
        let mut actual = diff.removed.clone();
        expect.sort();
        actual.sort();
        let ok = expect == actual && diff.added.is_empty() && diff.mutated.is_empty();
        if !ok {
            self.scene = before;
            return Denial::Internal("恢复后置校验失败，已回滚".into()).to_json();
        }
        let fp_now = self.scene.fingerprint();
        let restored = fp_now == rec.fingerprint_before;
        if let Some(r) = self.ops.get_mut(&op_id) {
            r.state = OpState::UndoDone;
        }
        self.logln(&format!("UNDO op={} removed={} ok", op_id, expect.len()));

        let mut m = Json::obj();
        m.insert("ok".into(), json::b(true));
        m.insert("operation_id".into(), json::s(&op_id));
        m.insert("state".into(), json::s(OpState::UndoDone.label()));
        m.insert(
            "removed_objects".into(),
            Json::Arr(expect.iter().map(|s| json::s(s)).collect()),
        );
        m.insert("diff".into(), diff.to_json());
        m.insert("fingerprint_now".into(), json::s(&fp_now));
        m.insert("restored_to_before".into(), json::b(restored));
        m.insert("used_global_undo".into(), json::b(false));
        Json::Obj(m)
    }
}

pub fn is_loopback_origin(o: &str) -> bool {
    let host = o
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_start_matches("ws://")
        .split('/')
        .next()
        .unwrap_or("");
    let bare = host.split(':').next().unwrap_or("");
    bare == "127.0.0.1" || bare == "localhost" || bare == "[::1]" || bare == "::1"
}
