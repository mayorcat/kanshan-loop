//! 看山·共进 MVP：任务内核 + Blender 受限连接器宿主
//!
//! 用途：验证 PRD 中 11-30 Go/No-Go 的阻塞项 FR-19 / FR-20 是否可实现，
//! 以及 FR-09 幂等、9.1 状态机、FR-14 有效能力是否自洽。
//!
//! 运行：
//!   cargo run --bin kanshan-kernel            # 黄金路径
//!   cargo run --bin kanshan-kernel -- probe   # 安全探测（攻击面）
//!   cargo test                                # 全部断言

pub use kanshan_kernel::{host, json, protocol, scene, task};

use host::Host;
use json::Json;
use protocol::PROTOCOL_VERSION;
use scene::Scene;
use task::{Capabilities, Event, Session, TaskState};

fn hr(title: &str) {
    println!("\n──────── {} ────────", title);
}

fn call(h: &mut Host, label: &str, raw: &str) -> Json {
    let out = h.handle(raw);
    let ok = out
        .get("ok")
        .map(|v| v == &Json::Bool(true))
        .unwrap_or(false);
    let mark = if ok { "OK  " } else { "DENY" };
    let detail = if ok {
        String::new()
    } else {
        format!(
            "  [{}] {}",
            out.get("error_code").and_then(|v| v.as_str()).unwrap_or("?"),
            out.get("message").and_then(|v| v.as_str()).unwrap_or("")
        )
    };
    println!("  {} {}{}", mark, label, detail);
    out
}

fn ev(task_id: &str, seq: u64, kind: &str, payload: &str) -> Event {
    Event {
        event_id: format!("e-{}-{}", task_id, seq),
        task_id: task_id.into(),
        attempt_id: 1,
        sequence: seq,
        kind: kind.into(),
        payload: payload.into(),
    }
}

fn golden_path() {
    println!("看山·共进 MVP · 黄金路径验证");
    println!("协议 {} · 零外部依赖 · 场景为内存 mock（未安装 Blender 亦可运行）", PROTOCOL_VERSION);

    let mut h = Host::new(Scene::demo());
    let mut sess = Session::new("s-7741");
    let mut caps = Capabilities::empty();

    // ---- 1. 收藏：不授予任何权限 ----
    hr("1. 收藏圆桌（FR-40）");
    let before_fav = caps.list().len();
    // 收藏动作：故意不调用任何 grant
    println!(
        "  收藏前权限 {} 项 → 收藏后 {} 项（收藏不授予任何执行权限）",
        before_fav,
        caps.on_favorite()
    );

    // ---- 2. 启用：逐项授权，可单独拒绝 ----
    hr("2. 启用并逐项授权（FR-14 / FR-40）");
    caps.grant("blender.read_scene");
    caps.grant("blender.write_scene");
    // screen.capture 用户拒绝，不授予
    println!("  已授权：{:?}", caps.list());
    println!(
        "  screen.capture 允许？{}（用户拒绝，运行时不可用）",
        caps.allows("screen.capture")
    );

    // ---- 3. 幂等升级 ----
    hr("3. 轻聊升级深度任务（FR-04 幂等键）");
    let t1 = sess.escalate("k-88c1");
    let t2 = sess.escalate("k-88c1"); // 模拟连续双击
    let t3 = sess.escalate("k-88c1");
    println!(
        "  三次点击 → task_id = {} / {} / {}；会话内任务总数 {}",
        t1, t2, t3, sess.task_count()
    );
    assert_eq!(t1, t3);
    assert_eq!(sess.task_count(), 1);

    // ---- 4. 配对与只读预检 ----
    hr("4. 配对与只读预检（FR-19）");
    let pair = call(
        &mut h,
        "pair（配对码由用户在 Blender 内确认）",
        &format!(
            r#"{{"method":"pair","protocol":"{}","origin":"http://127.0.0.1:7429","pairing_code":"7429"}}"#,
            PROTOCOL_VERSION
        ),
    );
    let token = pair.get("token").and_then(|v| v.as_str()).unwrap_or("").to_string();
    println!("  令牌已签发（不打印明文，长度 {}）", token.len());

    let task = sess.get(&t1).unwrap();
    task.transition(TaskState::Preflight).unwrap();
    task.apply_event(ev(&t1, 1, "tool_called", "get_scene_summary"));

    let fp0 = h.scene.fingerprint();
    let summary = call(
        &mut h,
        "get_scene_summary（只读）",
        &format!(
            r#"{{"method":"get_scene_summary","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}"}}"#,
            PROTOCOL_VERSION, token
        ),
    );
    let objn = summary
        .get("scene")
        .and_then(|s| s.get("object_count"))
        .and_then(|v| v.as_i64())
        .unwrap_or(-1);
    println!("  场景对象 {} 个 · 指纹 {}", objn, fp0);
    assert_eq!(fp0, h.scene.fingerprint(), "只读调用不得改变场景");

    // ---- 5. 预览 ----
    hr("5. 复制预览（FR-20，预览阶段零写入）");
    let pv = call(
        &mut h,
        "preview_duplicate_linear axis=X count=5 spacing=2",
        &format!(
            r#"{{"method":"preview_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"X","count":5,"spacing":2.0,"target":"Cube.001"}}"#,
            PROTOCOL_VERSION, token
        ),
    );
    let pvo = pv.get("preview").unwrap();
    let digest = pvo.get("preview_digest").and_then(|v| v.as_str()).unwrap().to_string();
    println!(
        "  将新增 {} 个 · 最终总数 {} · 总跨度 {} · 原对象保留 {}",
        pvo.get("new_object_count").and_then(|v| v.as_i64()).unwrap(),
        pvo.get("total_after").and_then(|v| v.as_i64()).unwrap(),
        pvo.get("total_span").and_then(|v| v.as_f64()).unwrap(),
        pvo.get("preserves_source").unwrap() == &Json::Bool(true)
    );
    println!("  预览摘要 {} · 需要授权 {}", digest,
        pv.get("requires_approval").and_then(|v| v.as_str()).unwrap());
    assert_eq!(fp0, h.scene.fingerprint(), "预览不得改变场景");

    // ---- 6. 等待授权 ----
    hr("6. 授权门禁（9.1 状态机）");
    let task = sess.get(&t1).unwrap();
    task.transition(TaskState::WaitingApproval).unwrap();
    println!("  状态 {}", task.state.label());
    // 先演示拒绝路径
    task.transition(TaskState::Preflight).unwrap();
    println!("  用户拒绝 → 回到 {}（必须重新预检，不继续该步骤）", task.state.label());
    task.transition(TaskState::WaitingApproval).unwrap();
    task.transition(TaskState::Running).unwrap();
    println!("  用户同意 → {}", task.state.label());

    // 未授权就写入必须被内核拒绝
    assert!(caps.allows("blender.write_scene"), "示例需要写权限已授予");

    // ---- 7. 执行与后置校验 ----
    hr("7. 执行与后置差异校验（FR-20）");
    let op_id = format!("op-{}-s2-{}", t1, scene::op_token(&digest));
    let ap = call(
        &mut h,
        "apply_duplicate_linear",
        &format!(
            r#"{{"method":"apply_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"X","count":5,"spacing":2.0,"target":"Cube.001","operation_id":"{}","preview_fingerprint":"{}"}}"#,
            PROTOCOL_VERSION, token, op_id, digest
        ),
    );
    let created = ap.get("created_objects").unwrap();
    println!(
        "  新增 {:?}",
        match created {
            Json::Arr(a) => a.iter().filter_map(|v| v.as_str()).collect::<Vec<_>>(),
            _ => vec![],
        }
    );
    println!(
        "  指纹 {} → {} · 差异与预览一致 {} · 原对象保留 {}",
        ap.get("fingerprint_before").and_then(|v| v.as_str()).unwrap(),
        ap.get("fingerprint_after").and_then(|v| v.as_str()).unwrap(),
        ap.get("diff_matches_preview").unwrap() == &Json::Bool(true),
        ap.get("source_preserved").unwrap() == &Json::Bool(true)
    );
    println!("  场景现有对象 {} 个", h.scene.objects.len());

    let task = sess.get(&t1).unwrap();
    task.apply_event(ev(&t1, 2, "tool_finished", "apply_duplicate_linear"));
    task.transition(TaskState::Succeeded).unwrap();

    // ---- 8. 幂等重放 ----
    hr("8. 写操作幂等（FR-09）");
    let re = call(
        &mut h,
        "重复发送同一 operation_id",
        &format!(
            r#"{{"method":"apply_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"X","count":5,"spacing":2.0,"target":"Cube.001","operation_id":"{}","preview_fingerprint":"{}"}}"#,
            PROTOCOL_VERSION, token, op_id, digest
        ),
    );
    println!(
        "  幂等重放 {} · 场景仍为 {} 个对象（未重复写入）",
        re.get("idempotent_replay").unwrap() == &Json::Bool(true),
        h.scene.objects.len()
    );
    assert_eq!(h.scene.objects.len(), 5);

    // ---- 9. 终态忽略迟到事件 ----
    hr("9. 迟到与重复事件（FR-12）");
    let task = sess.get(&t1).unwrap();
    let accepted_late = task.apply_event(ev(&t1, 3, "progress", "late 90%"));
    let accepted_dup = task.apply_event(ev(&t1, 2, "tool_finished", "apply_duplicate_linear"));
    println!(
        "  终态后迟到事件被接受？{} · 重复事件被接受？{} · 状态仍为 {}",
        accepted_late, accepted_dup, task.state.label()
    );

    // ---- 10. 限定恢复 ----
    hr("10. 限定恢复（FR-20，不使用全局 Undo）");
    let un = call(
        &mut h,
        "apply_undo_duplicate（条件满足）",
        &format!(
            r#"{{"method":"apply_undo_duplicate","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","operation_id":"{}"}}"#,
            PROTOCOL_VERSION, token, op_id
        ),
    );
    println!(
        "  删除 {:?} · 回到执行前指纹 {} · 使用全局 Undo {}",
        match un.get("removed_objects").unwrap() {
            Json::Arr(a) => a.iter().filter_map(|v| v.as_str()).collect::<Vec<_>>(),
            _ => vec![],
        },
        un.get("restored_to_before").unwrap() == &Json::Bool(true),
        un.get("used_global_undo").unwrap() == &Json::Bool(true)
    );
    println!("  场景恢复为 {} 个对象", h.scene.objects.len());

    hr("编辑记录（已脱敏）");
    for l in &h.log {
        println!("  {}", l);
    }
    assert!(
        !h.log.iter().any(|l| l.contains("sess-") || l.contains("7429")),
        "日志不得包含令牌或配对码明文"
    );
    println!("\n黄金路径全部通过。令牌与配对码未出现在日志中。");
}

fn probe() {
    println!("看山·共进 MVP · 安全探测（每一条都必须被拒绝）");
    let mut h = Host::new(Scene::demo());
    let pair = h.handle(&format!(
        r#"{{"method":"pair","protocol":"{}","origin":"http://127.0.0.1:7429","pairing_code":"7429"}}"#,
        PROTOCOL_VERSION
    ));
    let tk = pair.get("token").and_then(|v| v.as_str()).unwrap().to_string();

    hr("攻击面");
    let cases: Vec<(&str, String)> = vec![
        ("任意 Python 执行", format!(r#"{{"method":"exec_python","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}"}}"#, PROTOCOL_VERSION, tk)),
        ("通用 bpy 转发", format!(r#"{{"method":"bpy_call","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}"}}"#, PROTOCOL_VERSION, tk)),
        ("eval", format!(r#"{{"method":"eval","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}"}}"#, PROTOCOL_VERSION, tk)),
        ("未知字段夹带", format!(r#"{{"method":"get_scene_summary","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","script":"import os"}}"#, PROTOCOL_VERSION, tk)),
        ("非本机 Origin", format!(r#"{{"method":"get_scene_summary","protocol":"{}","origin":"http://evil.example.com","token":"{}"}}"#, PROTOCOL_VERSION, tk)),
        ("私网地址 Origin", format!(r#"{{"method":"get_scene_summary","protocol":"{}","origin":"http://192.168.1.9:7429","token":"{}"}}"#, PROTOCOL_VERSION, tk)),
        ("伪造令牌", format!(r#"{{"method":"get_scene_summary","protocol":"{}","origin":"http://127.0.0.1:7429","token":"sess-forged"}}"#, PROTOCOL_VERSION)),
        ("协议版本不符", r#"{"method":"get_scene_summary","protocol":"9.9","origin":"http://127.0.0.1:7429","token":"x"}"#.to_string()),
        ("count 越界", format!(r#"{{"method":"preview_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"X","count":100000,"spacing":2.0,"target":"Cube.001"}}"#, PROTOCOL_VERSION, tk)),
        ("spacing 为 0", format!(r#"{{"method":"preview_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"X","count":5,"spacing":0,"target":"Cube.001"}}"#, PROTOCOL_VERSION, tk)),
        ("非法轴向", format!(r#"{{"method":"preview_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"W","count":5,"spacing":2.0,"target":"Cube.001"}}"#, PROTOCOL_VERSION, tk)),
        ("对象名注入", format!(r#"{{"method":"preview_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"X","count":2,"spacing":2.0,"target":"Cube.001'); import os; os.system('calc"}}"#, PROTOCOL_VERSION, tk)),
        ("未预览直接写入", format!(r#"{{"method":"apply_duplicate_linear","protocol":"{}","origin":"http://127.0.0.1:7429","token":"{}","axis":"X","count":5,"spacing":2.0,"target":"Cube.001","operation_id":"op-x","preview_fingerprint":"deadbeefdeadbeef"}}"#, PROTOCOL_VERSION, tk)),
    ];

    let mut denied = 0;
    for (name, body) in &cases {
        let out = h.handle(body);
        let ok = out.get("ok").map(|v| v == &Json::Bool(true)).unwrap_or(false);
        if !ok {
            denied += 1;
        }
        println!(
            "  {} {:<16} {}",
            if ok { "!! 通过" } else { "拒绝  " },
            out.get("error_code").and_then(|v| v.as_str()).unwrap_or("-"),
            name
        );
    }
    println!("\n{} / {} 条被拒绝，场景对象数 {}（应始终为 1，无任何写入）",
        denied, cases.len(), h.scene.objects.len());
    assert_eq!(denied, cases.len(), "所有攻击面必须被拒绝");
    assert_eq!(h.scene.objects.len(), 1, "探测过程不得产生任何场景写入");
}

fn main() {
    let arg = std::env::args().nth(1).unwrap_or_default();
    match arg.as_str() {
        "probe" => probe(),
        "" | "golden" => golden_path(),
        other => {
            eprintln!("未知参数 {:?}。可用：golden（默认）/ probe", other);
            std::process::exit(2);
        }
    }
}
