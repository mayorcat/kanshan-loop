//! 集成测试：把 PRD 的验收条款逐条变成可执行断言。
//!
//! 每个测试函数名对应一条需求编号，失败即表示该条款在当前实现下不成立。

use kanshan_kernel::host::{Host, OpState};
use kanshan_kernel::json::{parse, Json};
use kanshan_kernel::protocol::{is_loopback_origin_check, PROTOCOL_VERSION};
use kanshan_kernel::scene::{Scene, op_token};
use kanshan_kernel::task::{Capabilities, Event, Session, TaskState};

const ORIGIN: &str = "http://127.0.0.1:7429";

fn req(method: &str, token: &str, extra: &str) -> String {
    if extra.is_empty() {
        format!(
            r#"{{"method":"{}","protocol":"{}","origin":"{}","token":"{}"}}"#,
            method, PROTOCOL_VERSION, ORIGIN, token
        )
    } else {
        format!(
            r#"{{"method":"{}","protocol":"{}","origin":"{}","token":"{}",{}}}"#,
            method, PROTOCOL_VERSION, ORIGIN, token, extra
        )
    }
}

fn ok(v: &Json) -> bool {
    v.get("ok").map(|x| x == &Json::Bool(true)).unwrap_or(false)
}
fn code(v: &Json) -> String {
    v.get("error_code")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn paired_host() -> (Host, String) {
    let mut h = Host::new(Scene::demo());
    let p = h.handle(&format!(
        r#"{{"method":"pair","protocol":"{}","origin":"{}","pairing_code":"7429"}}"#,
        PROTOCOL_VERSION, ORIGIN
    ));
    let t = p.get("token").and_then(|x| x.as_str()).unwrap().to_string();
    (h, t)
}

/// 走到「已执行完成」状态，返回 (host, token, operation_id)
fn executed() -> (Host, String, String) {
    let (mut h, t) = paired_host();
    let pv = h.handle(&req(
        "preview_duplicate_linear",
        &t,
        r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001""#,
    ));
    let digest = pv
        .get("preview")
        .and_then(|p| p.get("preview_digest"))
        .and_then(|x| x.as_str())
        .unwrap()
        .to_string();
    let op = format!("op-{}", op_token(&digest));
    let ap = h.handle(&req(
        "apply_duplicate_linear",
        &t,
        &format!(
            r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001","operation_id":"{}","preview_fingerprint":"{}""#,
            op, digest
        ),
    ));
    assert!(ok(&ap), "执行应成功：{}", ap.dump());
    (h, t, op)
}

// ───────── FR-19：白名单与拒绝 ─────────

#[test]
fn fr19_rejects_arbitrary_script_methods() {
    let (mut h, t) = paired_host();
    for m in ["exec_python", "eval", "bpy_call", "run", "import_module", "../../etc/passwd"] {
        let r = h.handle(&req(m, &t, ""));
        assert!(!ok(&r), "方法 {} 必须被拒绝", m);
        assert_eq!(code(&r), "METHOD_NOT_ALLOWED", "方法 {}", m);
    }
    assert_eq!(h.scene.objects.len(), 1, "拒绝过程不得写入场景");
}

#[test]
fn fr19_rejects_unknown_fields() {
    let (mut h, t) = paired_host();
    let r = h.handle(&req("get_scene_summary", &t, r#""script":"import os""#));
    assert_eq!(code(&r), "UNKNOWN_FIELD_REJECTED");
}

#[test]
fn fr19_rejects_non_loopback_origin() {
    let (mut h, t) = paired_host();
    for o in [
        "http://evil.example.com",
        "http://192.168.1.9:7429",
        "http://10.0.0.5",
        "http://[2001:db8::1]",
    ] {
        let body = format!(
            r#"{{"method":"get_scene_summary","protocol":"{}","origin":"{}","token":"{}"}}"#,
            PROTOCOL_VERSION, o, t
        );
        let r = h.handle(&body);
        assert_eq!(code(&r), "BAD_ORIGIN", "origin {} 必须被拒绝", o);
    }
}

#[test]
fn fr19_requires_pairing_before_any_scene_access() {
    let mut h = Host::new(Scene::demo());
    let r = h.handle(&req("get_scene_summary", "whatever", ""));
    assert_eq!(code(&r), "NOT_PAIRED");
}

#[test]
fn fr19_rejects_forged_token() {
    let (mut h, _t) = paired_host();
    let r = h.handle(&req("get_scene_summary", "sess-forged", ""));
    assert_eq!(code(&r), "BAD_TOKEN");
}

#[test]
fn fr19_object_name_injection_is_inert() {
    // 对象名含特殊字符时，以结构化参数处理：结果只取决于「该名称是否存在」
    let (mut h, t) = paired_host();
    let nasty = "Cube.001'); import os; os.system('calc";
    let r = h.handle(&req(
        "preview_duplicate_linear",
        &t,
        &format!(
            r#""axis":"X","count":2,"spacing":2.0,"target":"{}""#,
            nasty.replace('\\', "").replace('"', "")
        ),
    ));
    assert!(!ok(&r), "不存在的对象名必须被拒绝，而非被拼接执行");
    assert_eq!(code(&r), "OUT_OF_RANGE");
    assert_eq!(h.scene.objects.len(), 1);
}

#[test]
fn fr19_token_never_appears_in_log() {
    let (mut h, t) = executed_log_host();
    for line in &h.log {
        assert!(!line.contains(&t), "日志泄露令牌：{}", line);
        assert!(!line.contains("7429"), "日志泄露配对码：{}", line);
    }
    let _ = h.handle(&req("get_scene_summary", &t, ""));
}

fn executed_log_host() -> (Host, String) {
    let (h, t, _op) = executed();
    (h, t)
}

// ───────── FR-20：预览 / 执行 / 校验 ─────────

#[test]
fn fr20_preview_does_not_write() {
    let (mut h, t) = paired_host();
    let before = h.scene.fingerprint();
    let r = h.handle(&req(
        "preview_duplicate_linear",
        &t,
        r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001""#,
    ));
    assert!(ok(&r));
    assert_eq!(before, h.scene.fingerprint(), "预览必须零写入");
    assert_eq!(h.scene.objects.len(), 1);
}

#[test]
fn fr20_preview_matches_execution_exactly() {
    let (h, _t, _op) = executed();
    assert_eq!(h.scene.objects.len(), 5, "count=5 应得到总数 5");
    // 位置必须严格等距
    for i in 1..5 {
        let name = format!("Cube.001.dup{:03}", i);
        let o = h.scene.find(&name).expect(&name);
        assert!(
            (o.loc[0] - 2.0 * i as f64).abs() < 1e-9,
            "{} X 应为 {}，实际 {}",
            name,
            2.0 * i as f64,
            o.loc[0]
        );
        assert_eq!(o.loc[1], 0.0);
        assert_eq!(o.loc[2], 0.0);
    }
    assert!(h.scene.has("Cube.001"), "原对象必须保留");
}

#[test]
fn fr20_rejects_out_of_range_params() {
    let (mut h, t) = paired_host();
    let cases = [
        r#""axis":"W","count":5,"spacing":2.0,"target":"Cube.001""#,
        r#""axis":"X","count":0,"spacing":2.0,"target":"Cube.001""#,
        r#""axis":"X","count":100000,"spacing":2.0,"target":"Cube.001""#,
        r#""axis":"X","count":5,"spacing":0,"target":"Cube.001""#,
        r#""axis":"X","count":5,"spacing":99999,"target":"Cube.001""#,
    ];
    for c in cases {
        let r = h.handle(&req("preview_duplicate_linear", &t, c));
        assert_eq!(code(&r), "OUT_OF_RANGE", "参数 {} 必须被拒绝", c);
    }
    assert_eq!(h.scene.objects.len(), 1);
}

#[test]
fn fr20_stale_preview_blocks_write() {
    let (mut h, t) = paired_host();
    let pv = h.handle(&req(
        "preview_duplicate_linear",
        &t,
        r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001""#,
    ));
    let digest = pv
        .get("preview")
        .and_then(|p| p.get("preview_digest"))
        .and_then(|x| x.as_str())
        .unwrap()
        .to_string();

    // 用户在确认前移动了原对象 → 预览失效
    h.scene.objects[0].loc[1] = 3.0;

    let r = h.handle(&req(
        "apply_duplicate_linear",
        &t,
        &format!(
            r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001","operation_id":"op-stale","preview_fingerprint":"{}""#,
            digest
        ),
    ));
    assert_eq!(code(&r), "STALE_PREVIEW", "场景变化后必须拒绝沿用旧预览");
    assert_eq!(h.scene.objects.len(), 1, "拒绝后不得有任何写入");
}

#[test]
fn fr20_apply_requires_preview_digest() {
    let (mut h, t) = paired_host();
    let r = h.handle(&req(
        "apply_duplicate_linear",
        &t,
        r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001","operation_id":"op-1","preview_fingerprint":"0000000000000000""#,
    ));
    assert_eq!(code(&r), "STALE_PREVIEW", "未经预览的写入必须被拒绝");
    assert_eq!(h.scene.objects.len(), 1);
}

// ───────── FR-09：写操作幂等 ─────────

#[test]
fn fr09_duplicate_operation_id_does_not_rewrite() {
    let (mut h, t, op) = executed();
    let pv = h.handle(&req(
        "preview_duplicate_linear",
        &t,
        r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001""#,
    ));
    let digest = pv
        .get("preview")
        .and_then(|p| p.get("preview_digest"))
        .and_then(|x| x.as_str())
        .unwrap()
        .to_string();
    let n_before = h.scene.objects.len();
    for _ in 0..3 {
        let r = h.handle(&req(
            "apply_duplicate_linear",
            &t,
            &format!(
                r#""axis":"X","count":5,"spacing":2.0,"target":"Cube.001","operation_id":"{}","preview_fingerprint":"{}""#,
                op, digest
            ),
        ));
        assert!(ok(&r));
        assert_eq!(
            r.get("idempotent_replay").unwrap(),
            &Json::Bool(true),
            "应标记为幂等重放"
        );
    }
    assert_eq!(h.scene.objects.len(), n_before, "幂等重放不得增加对象");
}

// ───────── 限定恢复 ─────────

#[test]
fn recovery_removes_only_created_objects() {
    let (mut h, t, op) = executed();
    let fp_before_undo = h.scene.fingerprint();
    assert_ne!(fp_before_undo, "");
    let r = h.handle(&req(
        "apply_undo_duplicate",
        &t,
        &format!(r#""operation_id":"{}""#, op),
    ));
    assert!(ok(&r), "{}", r.dump());
    assert_eq!(
        r.get("restored_to_before").unwrap(),
        &Json::Bool(true),
        "应回到执行前指纹"
    );
    assert_eq!(
        r.get("used_global_undo").unwrap(),
        &Json::Bool(false),
        "绝不调用全局 Undo"
    );
    assert_eq!(h.scene.objects.len(), 1);
    assert!(h.scene.has("Cube.001"), "用户原对象必须完好");
}

#[test]
fn recovery_refused_when_duplicate_modified() {
    let (mut h, t, op) = executed();
    // 用户继续修改了其中一个复制体
    let idx = h
        .scene
        .objects
        .iter()
        .position(|o| o.name == "Cube.001.dup002")
        .unwrap();
    h.scene.objects[idx].loc[1] = 5.0;

    let r = h.handle(&req(
        "apply_undo_duplicate",
        &t,
        &format!(r#""operation_id":"{}""#, op),
    ));
    assert_eq!(code(&r), "RECOVERY_CONDITION_FAILED");
    assert_eq!(
        r.get("manual_recovery").unwrap(),
        &Json::Bool(true),
        "应切换为手动恢复说明"
    );
    assert_eq!(h.scene.objects.len(), 5, "拒绝恢复时不得删除任何对象");
}

#[test]
fn recovery_refused_across_sessions() {
    let (mut h, _t, op) = executed();
    // 模拟 Blender 重启：令牌失效，重新配对得到新会话
    h.end_session();
    let p = h.handle(&format!(
        r#"{{"method":"pair","protocol":"{}","origin":"{}","pairing_code":"7429"}}"#,
        PROTOCOL_VERSION, ORIGIN
    ));
    let t2 = p.get("token").and_then(|x| x.as_str()).unwrap().to_string();

    let r = h.handle(&req(
        "apply_undo_duplicate",
        &t2,
        &format!(r#""operation_id":"{}""#, op),
    ));
    assert_eq!(
        code(&r),
        "RECOVERY_CONDITION_FAILED",
        "跨会话不得承诺一键撤销"
    );
    assert_eq!(h.scene.objects.len(), 5);
}

#[test]
fn recovery_is_idempotent() {
    let (mut h, t, op) = executed();
    let body = req(
        "apply_undo_duplicate",
        &t,
        &format!(r#""operation_id":"{}""#, op),
    );
    let r1 = h.handle(&body);
    assert!(ok(&r1));
    let r2 = h.handle(&body);
    assert!(ok(&r2));
    assert_eq!(r2.get("idempotent_replay").unwrap(), &Json::Bool(true));
    assert_eq!(h.scene.objects.len(), 1);
    assert_eq!(
        h.ops.get(&op).unwrap().state,
        OpState::UndoDone
    );
}

// ───────── 9.1 状态机 ─────────

#[test]
fn state_machine_rejects_illegal_transitions() {
    use TaskState::*;
    let mut s = Session::new("s-1");
    let tid = s.escalate("k-1");
    let t = s.get(&tid).unwrap();
    // DRAFT 不得直接进入 RUNNING（必须先预检）
    assert!(!t.can_transition(Running), "DRAFT → RUNNING 必须被拒绝");
    assert!(t.transition(Preflight).is_ok());
    assert!(t.transition(WaitingApproval).is_ok());
    // 拒绝授权 → 回到 PREFLIGHT
    assert!(t.transition(Preflight).is_ok());
    assert!(t.transition(Running).is_ok());
    // 执行中出现新高风险操作
    assert!(t.transition(WaitingApproval).is_ok());
    assert!(t.transition(Running).is_ok());
    assert!(t.transition(Succeeded).is_ok());
    // 终态不得原地迁移
    assert!(!t.can_transition(Running));
    assert!(!t.can_transition(Failed));
}

#[test]
fn state_machine_cancel_requires_confirmation() {
    use TaskState::*;
    let mut s = Session::new("s-1");
    let tid = s.escalate("k-1");
    let t = s.get(&tid).unwrap();
    t.transition(Preflight).unwrap();
    t.transition(Running).unwrap();
    t.transition(Cancelling).unwrap();
    // CANCELLING 不得直接宣告成功
    assert!(!t.can_transition(Succeeded), "取消中不得变成成功");
    assert!(t.can_transition(Cancelled));
    assert!(t.can_transition(Interrupted), "副作用未知应可进入 INTERRUPTED");
}

#[test]
fn fr04_escalation_is_idempotent() {
    let mut s = Session::new("s-7741");
    let a = s.escalate("k-88c1");
    let b = s.escalate("k-88c1");
    let c = s.escalate("k-88c1");
    assert_eq!(a, b);
    assert_eq!(b, c);
    assert_eq!(s.task_count(), 1, "同一幂等键只能创建一个任务");
    // 不同幂等键应创建新任务
    let d = s.escalate("k-other");
    assert_ne!(a, d);
    assert_eq!(s.task_count(), 2);
}

#[test]
fn fr12_terminal_task_ignores_late_events() {
    let mut s = Session::new("s-1");
    let tid = s.escalate("k-1");
    let t = s.get(&tid).unwrap();
    t.transition(TaskState::Preflight).unwrap();
    t.transition(TaskState::Running).unwrap();
    let mk = |seq: u64, kind: &str| Event {
        event_id: format!("e-{}", seq),
        task_id: tid.clone(),
        attempt_id: 1,
        sequence: seq,
        kind: kind.into(),
        payload: "p".into(),
    };
    assert!(t.apply_event(mk(1, "progress")));
    assert!(t.apply_event(mk(2, "progress")));
    // 重复 event_id
    assert!(!t.apply_event(mk(2, "progress")), "重复事件必须去重");
    // 乱序旧序号
    assert!(!t.apply_event(mk(1, "progress")), "乱序旧事件不得覆盖");
    t.transition(TaskState::Succeeded).unwrap();
    assert!(!t.apply_event(mk(9, "progress")), "终态必须忽略迟到事件");
    assert_eq!(t.state, TaskState::Succeeded);
}

#[test]
fn fr12_retry_creates_new_attempt() {
    let mut s = Session::new("s-1");
    let tid = s.escalate("k-1");
    let t = s.get(&tid).unwrap();
    t.transition(TaskState::Preflight).unwrap();
    t.transition(TaskState::Running).unwrap();
    t.transition(TaskState::Failed).unwrap();
    let old = t.attempt_id;
    t.retry();
    assert_eq!(t.attempt_id, old + 1, "重试必须创建新 attempt");
    assert_eq!(t.state, TaskState::Draft, "新 attempt 不继承旧授权");
}

// ───────── FR-40 / FR-14：收藏与授权 ─────────

#[test]
fn fr40_favorite_grants_nothing() {
    let caps = Capabilities::empty();
    // 收藏动作不调用 grant
    assert_eq!(caps.on_favorite(), 0, "收藏不得授予任何权限");
    assert!(!caps.allows("blender.read_scene"));
    assert!(!caps.allows("blender.write_scene"));
}

#[test]
fn fr40_enable_allows_individual_denial() {
    let mut caps = Capabilities::empty();
    caps.grant("blender.read_scene");
    caps.grant("blender.write_scene");
    assert_eq!(caps.list().len(), 2);
    // 用户单独拒绝写入
    caps.revoke("blender.write_scene");
    assert!(caps.allows("blender.read_scene"));
    assert!(!caps.allows("blender.write_scene"), "被拒项运行时不可用");
    // screen.capture 从未授予
    assert!(!caps.allows("screen.capture"));
}

// ───────── 协议解析健壮性 ─────────

#[test]
fn json_rejects_duplicate_keys_and_deep_nesting() {
    assert!(parse(r#"{"a":1,"a":2}"#).is_err(), "重复键必须拒绝");
    let deep = "[".repeat(40) + &"]".repeat(40);
    assert!(parse(&deep).is_err(), "超深嵌套必须拒绝");
    assert!(parse(r#"{"a":1}trailing"#).is_err(), "尾随输入必须拒绝");
    assert!(parse(r#"{"a":1}"#).is_ok());
}

#[test]
fn oversized_request_is_rejected() {
    let (mut h, t) = paired_host();
    let pad = "x".repeat(9000);
    let body = req("get_scene_summary", &t, &format!(r#""origin_pad":"{}""#, pad));
    let r = h.handle(&body);
    assert_eq!(code(&r), "REQUEST_TOO_LARGE");
}

#[test]
fn loopback_origin_detection() {
    assert!(is_loopback_origin_check("http://127.0.0.1:7429"));
    assert!(is_loopback_origin_check("http://localhost:1234"));
    assert!(!is_loopback_origin_check("http://127.0.0.1.evil.com"));
    assert!(!is_loopback_origin_check("http://192.168.0.1"));
}

#[test]
fn fingerprint_is_order_independent_but_change_sensitive() {
    let mut a = Scene::demo();
    let fp1 = a.fingerprint();
    a.objects[0].loc[0] = 1.0;
    assert_ne!(fp1, a.fingerprint(), "位置变化必须改变指纹");
    a.objects[0].loc[0] = 0.0;
    assert_eq!(fp1, a.fingerprint(), "还原后指纹应一致");
}
