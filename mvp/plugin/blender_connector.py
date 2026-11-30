"""看山·共进 MVP · Blender 受限连接器插件

对应 PRD FR-19 / 03 §11.2 的硬约束，逐条落在代码里：

- 仅监听 127.0.0.1，拒绝任何非本机来源
- 用户必须在 Blender 界面内确认一次性配对码，才换取本会话随机令牌
- 方法白名单只有四个，不存在通用 bpy 转发
- 绝不使用 exec / eval / getattr 动态派发
- 对象以不透明名称传递，绝不拼接 Python 字符串
- 令牌不写入日志
- 写操作绑定 operation_id，工具侧去重
- 恢复只删除本次 operation 生成的对象，不调用 bpy.ops.ed.undo()

安装：Blender → Edit → Preferences → Add-ons → Install → 选择本文件
启用后在 View3D 侧栏 "看山" 面板点击「启动连接器」，面板会显示配对码。

独立自检（无需 Blender）：
    python blender_connector.py --selftest
"""

bl_info = {
    "name": "看山·共进 受限连接器",
    "author": "看山·共进 MVP",
    "version": (0, 1, 0),
    "blender": (4, 0, 0),
    "location": "View3D > Sidebar > 看山",
    "description": "仅本机、仅四个白名单方法的受限连接器；不提供任意脚本执行",
    "category": "System",
}

import json
import secrets
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

PROTOCOL_VERSION = "1.0"
BIND_HOST = "127.0.0.1"
BIND_PORT = 7429
MAX_BODY = 8 * 1024

METHOD_WHITELIST = (
    "pair",
    "get_scene_summary",
    "preview_duplicate_linear",
    "apply_duplicate_linear",
    "apply_undo_duplicate",
)

ALLOWED_FIELDS = {
    "pair": {"method", "protocol", "origin", "pairing_code"},
    "get_scene_summary": {"method", "protocol", "origin", "token"},
    "preview_duplicate_linear": {
        "method", "protocol", "origin", "token", "axis", "count", "spacing", "target",
    },
    "apply_duplicate_linear": {
        "method", "protocol", "origin", "token", "axis", "count", "spacing", "target",
        "operation_id", "preview_fingerprint",
    },
    "apply_undo_duplicate": {"method", "protocol", "origin", "token", "operation_id"},
}

MIN_COUNT, MAX_COUNT = 1, 64
MIN_SPACING, MAX_SPACING = 0.001, 1000.0
AXES = {"X": 0, "Y": 1, "Z": 2}


class State:
    """连接器会话状态。令牌只存在内存，不落盘、不进日志。"""

    def __init__(self):
        self.pairing_code = None
        self.token = None
        self.operations = {}   # operation_id -> record
        self.last_preview = None
        self.log = []

    def new_pairing_code(self):
        self.pairing_code = "%04d" % secrets.randbelow(10000)
        return self.pairing_code

    def issue_token(self):
        self.token = "sess-" + secrets.token_hex(16)
        return self.token

    def end_session(self):
        self.token = None
        self.last_preview = None

    def logln(self, line):
        safe = line
        if self.token:
            safe = safe.replace(self.token, "<redacted-token>")
        if self.pairing_code:
            safe = safe.replace(self.pairing_code, "<redacted-code>")
        self.log.append(safe)
        if len(self.log) > 200:
            del self.log[0]


STATE = State()


def deny(code, message):
    return {"ok": False, "error_code": code, "message": message}


def is_loopback(origin):
    host = origin
    for p in ("http://", "https://", "ws://"):
        if host.startswith(p):
            host = host[len(p):]
    host = host.split("/")[0]
    bare = host.split(":")[0]
    return bare in ("127.0.0.1", "localhost", "::1", "[::1]")


def fnv1a64(data):
    h = 0xCBF29CE484222325
    for b in data:
        h ^= b
        h = (h * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF
    return h


def fingerprint(objects):
    """与 Rust 侧 scene.rs 保持同一算法，便于两端交叉验证。"""
    rows = []
    for o in objects:
        rows.append(
            "%s|%s|%.6f,%.6f,%.6f|%.6f,%.6f,%.6f"
            % (o["name"], o["kind"],
               o["loc"][0], o["loc"][1], o["loc"][2],
               o["scale"][0], o["scale"][1], o["scale"][2])
        )
    rows.sort()
    return "%016x" % fnv1a64(";".join(rows).encode("utf-8"))


def preview_digest(source, axis, spacing, total_after, new_objects, scene_fp):
    names = [
        "%s@%.6f,%.6f,%.6f" % (o["name"], o["loc"][0], o["loc"][1], o["loc"][2])
        for o in new_objects
    ]
    seed = "%s|%s|%.6f|%d|%s|%s" % (
        source, axis, spacing, total_after, ";".join(names), scene_fp,
    )
    return "%016x" % fnv1a64(seed.encode("utf-8"))


# ───────────────────────── 场景适配层 ─────────────────────────
# 分离 Blender 依赖：selftest 用纯字典场景，真实运行用 bpy。

class MockScene:
    """自检用内存场景，字段与 Rust 侧 Scene 对齐。"""

    def __init__(self):
        self.objects = [{
            "name": "Cube.001", "kind": "MESH",
            "loc": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0],
            "selected": True, "created_by_op": None,
        }]

    def snapshot(self):
        return [dict(o, loc=list(o["loc"]), scale=list(o["scale"])) for o in self.objects]

    def find(self, name):
        for o in self.objects:
            if o["name"] == name:
                return o
        return None

    def add_copy(self, src, name, loc, op_id):
        self.objects.append({
            "name": name, "kind": src["kind"],
            "loc": list(loc), "scale": list(src["scale"]),
            "selected": False, "created_by_op": op_id,
        })

    def remove_by_op(self, op_id):
        removed = [o["name"] for o in self.objects if o.get("created_by_op") == op_id]
        self.objects = [o for o in self.objects if o.get("created_by_op") != op_id]
        return removed


class BlenderScene:
    """真实 Blender 场景适配。只用具名 bpy.data API，不做动态派发。"""

    def __init__(self):
        import bpy  # 延迟导入：自检环境无 bpy
        self.bpy = bpy

    def snapshot(self):
        out = []
        ctx = self.bpy.context
        selected_names = {o.name for o in ctx.selected_objects} if ctx else set()
        for o in self.bpy.data.objects:
            out.append({
                "name": o.name,
                "kind": o.type,
                "loc": [float(o.location[0]), float(o.location[1]), float(o.location[2])],
                "scale": [float(o.scale[0]), float(o.scale[1]), float(o.scale[2])],
                "selected": o.name in selected_names,
                "created_by_op": o.get("kanshan_op") or None,
            })
        return out

    def find(self, name):
        for o in self.snapshot():
            if o["name"] == name:
                return o
        return None

    def add_copy(self, src, name, loc, op_id):
        obj = self.bpy.data.objects.get(src["name"])
        if obj is None:
            raise KeyError(src["name"])
        dup = obj.copy()
        if obj.data is not None:
            dup.data = obj.data  # 共享网格数据，不复制几何
        dup.name = name
        dup.location = (loc[0], loc[1], loc[2])
        # 自定义属性做本次操作标记，限定恢复据此识别
        dup["kanshan_op"] = op_id
        for coll in obj.users_collection:
            coll.objects.link(dup)

    def remove_by_op(self, op_id):
        removed = []
        for o in list(self.bpy.data.objects):
            if o.get("kanshan_op") == op_id:
                removed.append(o.name)
                self.bpy.data.objects.remove(o, do_unlink=True)
        return removed


# ───────────────────────── 方法实现 ─────────────────────────

def validate_params(method, req):
    axis = req.get("axis")
    if not isinstance(axis, str) or axis not in AXES:
        return None, deny("OUT_OF_RANGE", "axis 必须为 X / Y / Z")
    count = req.get("count")
    if not isinstance(count, int) or isinstance(count, bool):
        return None, deny("BAD_TYPE", "count 必须为整数")
    if count < MIN_COUNT or count > MAX_COUNT:
        return None, deny("OUT_OF_RANGE", "count 允许范围 %d..=%d" % (MIN_COUNT, MAX_COUNT))
    spacing = req.get("spacing")
    if isinstance(spacing, bool) or not isinstance(spacing, (int, float)):
        return None, deny("BAD_TYPE", "spacing 必须为数字")
    spacing = float(spacing)
    if not (MIN_SPACING <= abs(spacing) <= MAX_SPACING):
        return None, deny(
            "OUT_OF_RANGE", "spacing 绝对值允许范围 %s..=%s" % (MIN_SPACING, MAX_SPACING)
        )
    target = req.get("target")
    if not isinstance(target, str) or not target:
        return None, deny("BAD_TYPE", "target 必须为对象名称字符串")
    return {"axis": axis, "count": count, "spacing": spacing, "target": target}, None


def build_preview(scene, p):
    objs = scene.snapshot()
    src = None
    for o in objs:
        if o["name"] == p["target"]:
            src = o
            break
    if src is None:
        return None, deny("OUT_OF_RANGE", "target 必须是当前场景中存在的对象名称")
    idx = AXES[p["axis"]]
    new_objects = []
    for i in range(1, p["count"]):
        loc = list(src["loc"])
        loc[idx] += p["spacing"] * i
        new_objects.append({"name": "%s.dup%03d" % (src["name"], i), "loc": loc})
    scene_fp = fingerprint(objs)
    pv = {
        "source": src["name"],
        "axis": p["axis"],
        "spacing": p["spacing"],
        "total_after": p["count"],
        "new_object_count": len(new_objects),
        "new_objects": new_objects,
        "total_span": abs(p["spacing"]) * (p["count"] - 1),
        "preserves_source": True,
        "scene_fingerprint": scene_fp,
    }
    pv["preview_digest"] = preview_digest(
        src["name"], p["axis"], p["spacing"], p["count"], new_objects, scene_fp
    )
    return pv, None


def scene_diff(before, after):
    nb = {o["name"] for o in before}
    na = {o["name"] for o in after}
    bmap = {o["name"]: o for o in before}
    amap = {o["name"]: o for o in after}
    mutated = [
        n for n in (nb & na)
        if bmap[n]["loc"] != amap[n]["loc"] or bmap[n]["scale"] != amap[n]["scale"]
    ]
    return {
        "added": sorted(na - nb),
        "removed": sorted(nb - na),
        "mutated": sorted(mutated),
    }


def handle(scene, raw_body):
    """协议入口。显式 if/elif 派发，绝不用 getattr 或 eval。"""
    if len(raw_body) > MAX_BODY:
        return deny("REQUEST_TOO_LARGE", "请求体超过 %d 字节" % MAX_BODY)
    try:
        req = json.loads(raw_body)
    except Exception as e:
        return deny("INTERNAL", "JSON 解析失败：%s" % e)
    if not isinstance(req, dict):
        return deny("INTERNAL", "请求必须是 JSON 对象")

    method = req.get("method")
    if not isinstance(method, str):
        return deny("MISSING_FIELD", "缺少 method")
    if method not in METHOD_WHITELIST:
        STATE.logln("DENY method=%s reason=not_whitelisted" % method)
        return deny(
            "METHOD_NOT_ALLOWED",
            "方法 %r 不在白名单内。允许：%s。本连接器不提供任意脚本执行或通用接口转发。"
            % (method, " / ".join(METHOD_WHITELIST)),
        )

    unknown = set(req.keys()) - ALLOWED_FIELDS[method]
    if unknown:
        STATE.logln("DENY method=%s unknown_field=%s" % (method, sorted(unknown)[0]))
        return deny("UNKNOWN_FIELD_REJECTED",
                    "%s 收到未知字段 %r，按默认拒绝策略整体拒绝。" % (method, sorted(unknown)[0]))

    if req.get("protocol") != PROTOCOL_VERSION:
        return deny("PROTOCOL_MISMATCH", "协议版本不匹配，期望 %s" % PROTOCOL_VERSION)

    origin = req.get("origin")
    if not isinstance(origin, str) or not is_loopback(origin):
        STATE.logln("DENY origin=%s" % origin)
        return deny("BAD_ORIGIN", "拒绝非本机来源 %r，仅接受 127.0.0.1" % origin)

    if method == "pair":
        if STATE.pairing_code is None:
            return deny("NOT_PAIRED", "请先在 Blender 的「看山」面板启动连接器")
        if req.get("pairing_code") != STATE.pairing_code:
            STATE.logln("DENY pair reason=bad_pairing_code")
            return deny("BAD_TOKEN", "配对码错误")
        tok = STATE.issue_token()
        STATE.logln("PAIR ok (token issued)")
        return {"ok": True, "token": tok, "protocol": PROTOCOL_VERSION,
                "methods": list(METHOD_WHITELIST)}

    if STATE.token is None:
        return deny("NOT_PAIRED", "插件未完成配对，默认拒绝所有场景访问")
    if req.get("token") != STATE.token:
        STATE.logln("DENY method=%s reason=bad_token" % method)
        return deny("BAD_TOKEN", "会话令牌无效或已失效")

    if method == "get_scene_summary":
        objs = scene.snapshot()
        STATE.logln("CALL get_scene_summary (read-only)")
        return {"ok": True, "scene": {
            "object_count": len(objs),
            "selected_count": sum(1 for o in objs if o["selected"]),
            "objects": objs,
            "fingerprint": fingerprint(objs),
        }}

    if method == "preview_duplicate_linear":
        p, err = validate_params(method, req)
        if err:
            return err
        fp_before = fingerprint(scene.snapshot())
        pv, err = build_preview(scene, p)
        if err:
            return err
        assert fp_before == fingerprint(scene.snapshot()), "预览必须零写入"
        STATE.last_preview = pv
        STATE.logln("CALL preview_duplicate_linear axis=%s count=%d (no write)"
                    % (p["axis"], p["count"]))
        return {"ok": True, "preview": pv, "requires_approval": "blender.write_scene"}

    if method == "apply_duplicate_linear":
        p, err = validate_params(method, req)
        if err:
            return err
        op_id = req.get("operation_id")
        if not isinstance(op_id, str) or not op_id:
            return deny("MISSING_FIELD", "缺少 operation_id")
        rec = STATE.operations.get(op_id)
        if rec and rec["state"] in ("DONE", "UNDO_DONE"):
            STATE.logln("IDEMPOTENT apply op=%s state=%s" % (op_id, rec["state"]))
            return {"ok": True, "idempotent_replay": True, "operation_id": op_id,
                    "state": rec["state"], "created_objects": rec["created"],
                    "note": "该 operation_id 已执行，未重复写入场景。"}

        before = scene.snapshot()
        fresh, err = build_preview(scene, p)
        if err:
            return err
        if req.get("preview_fingerprint") != fresh["preview_digest"]:
            STATE.logln("DENY apply STALE_PREVIEW")
            return deny("STALE_PREVIEW",
                        "预览已失效或未经预览，停止写入，必须重新预览。")
        existing = {o["name"] for o in before}
        for o in fresh["new_objects"]:
            if o["name"] in existing:
                return deny("OUT_OF_RANGE", "目标命名 %s 已存在，拒绝覆盖" % o["name"])

        STATE.operations[op_id] = {
            "state": "EXECUTING", "created": [],
            "fp_before": fingerprint(before), "fp_after": "",
            "session": STATE.token, "digest": fresh["preview_digest"],
        }
        src = scene.find(p["target"])
        created = []
        for o in fresh["new_objects"]:
            scene.add_copy(src, o["name"], o["loc"], op_id)
            created.append(o["name"])

        after = scene.snapshot()
        diff = scene_diff(before, after)
        consistent = (diff["added"] == sorted(created)
                      and not diff["removed"] and not diff["mutated"])
        if not consistent:
            scene.remove_by_op(op_id)
            STATE.operations[op_id]["state"] = "PREPARED"
            STATE.logln("FAIL apply op=%s reason=diff_mismatch" % op_id)
            return deny("INTERNAL", "执行差异与预览不一致，已回滚并停止后续写操作。")

        fp_after = fingerprint(after)
        STATE.operations[op_id].update(
            state="DONE", created=created, fp_after=fp_after)
        STATE.logln("APPLY op=%s created=%d fp=%s->%s"
                    % (op_id, len(created), STATE.operations[op_id]["fp_before"], fp_after))
        return {"ok": True, "operation_id": op_id, "state": "DONE",
                "created_objects": created, "diff": diff,
                "fingerprint_before": STATE.operations[op_id]["fp_before"],
                "fingerprint_after": fp_after,
                "diff_matches_preview": True,
                "source_preserved": scene.find(p["target"]) is not None}

    if method == "apply_undo_duplicate":
        op_id = req.get("operation_id")
        if not isinstance(op_id, str) or not op_id:
            return deny("MISSING_FIELD", "缺少 operation_id")
        rec = STATE.operations.get(op_id)
        if rec is None:
            return deny("RECOVERY_CONDITION_FAILED", "找不到该操作的日志记录")
        if rec["state"] == "UNDO_DONE":
            return {"ok": True, "idempotent_replay": True, "state": "UNDO_DONE"}
        if rec["state"] != "DONE":
            return deny("RECOVERY_CONDITION_FAILED",
                        "操作状态为 %s，只有 DONE 才可恢复" % rec["state"])
        if rec["session"] != STATE.token:
            return deny("RECOVERY_CONDITION_FAILED",
                        "该操作属于另一个 Blender 会话，跨会话不承诺一键撤销")
        before = scene.snapshot()
        if fingerprint(before) != rec["fp_after"]:
            STATE.logln("DENY undo op=%s reason=fingerprint_changed" % op_id)
            r = deny("RECOVERY_CONDITION_FAILED",
                     "场景指纹已变化，复制体或原对象被再次修改")
            r["manual_recovery"] = True
            r["candidates"] = [o["name"] for o in before if o["name"] in rec["created"]]
            r["hint"] = "入口应改为「查看手动恢复差异」，不得显示「可一键撤销」。"
            return r

        removed = scene.remove_by_op(op_id)
        after = scene.snapshot()
        diff = scene_diff(before, after)
        ok_undo = (diff["removed"] == sorted(rec["created"])
                   and not diff["added"] and not diff["mutated"])
        if not ok_undo:
            return deny("INTERNAL", "恢复后置校验失败")
        rec["state"] = "UNDO_DONE"
        fp_now = fingerprint(after)
        STATE.logln("UNDO op=%s removed=%d ok" % (op_id, len(removed)))
        return {"ok": True, "operation_id": op_id, "state": "UNDO_DONE",
                "removed_objects": sorted(removed), "diff": diff,
                "fingerprint_now": fp_now,
                "restored_to_before": fp_now == rec["fp_before"],
                "used_global_undo": False}

    return deny("METHOD_NOT_ALLOWED", "未实现的方法")


# ───────────────────────── HTTP 服务（仅本机） ─────────────────────────

class Handler(BaseHTTPRequestHandler):
    """只接受 POST /rpc，且只绑定在 127.0.0.1。"""

    scene_provider = None  # 由 start_server 注入

    def _send(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        # 不开放跨源访问：不发送任何 Access-Control-Allow-Origin
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        # 二次确认对端地址，防止绑定被意外放宽
        peer = self.client_address[0]
        if peer not in ("127.0.0.1", "::1"):
            self._send(deny("BAD_ORIGIN", "拒绝非本机连接 %s" % peer), 403)
            return
        if self.path != "/rpc":
            self._send(deny("METHOD_NOT_ALLOWED", "仅 /rpc"), 404)
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self._send(deny("INTERNAL", "Content-Length 非法"), 400)
            return
        if length > MAX_BODY:
            self._send(deny("REQUEST_TOO_LARGE", "请求体超过 %d 字节" % MAX_BODY), 413)
            return
        raw = self.rfile.read(length).decode("utf-8", "replace")
        scene = Handler.scene_provider()
        self._send(handle(scene, raw))

    def do_GET(self):
        self._send(deny("METHOD_NOT_ALLOWED", "仅支持 POST /rpc"), 405)

    def log_message(self, fmt, *args):
        # 不使用默认 stderr 日志：避免把请求内容（可能含令牌）写入控制台
        STATE.logln("HTTP %s" % (fmt % args))


_server = None
_thread = None


def start_server(scene_provider, port=BIND_PORT):
    global _server, _thread
    if _server is not None:
        return STATE.pairing_code
    Handler.scene_provider = scene_provider
    _server = HTTPServer((BIND_HOST, port), Handler)
    _thread = threading.Thread(target=_server.serve_forever, daemon=True)
    _thread.start()
    code = STATE.new_pairing_code()
    STATE.logln("connector listening on %s:%d" % (BIND_HOST, port))
    return code


def stop_server():
    global _server, _thread
    if _server is not None:
        _server.shutdown()
        _server.server_close()
        _server = None
        _thread = None
    STATE.end_session()
    STATE.pairing_code = None
    STATE.logln("connector stopped")


# ───────────────────────── Blender UI ─────────────────────────
# 仅在 Blender 内注册；自检环境无 bpy 时整段跳过。

try:
    import bpy
    from bpy.types import Operator, Panel

    _HAS_BPY = True
except Exception:
    _HAS_BPY = False


if _HAS_BPY:

    class KANSHAN_OT_start(Operator):
        bl_idname = "kanshan.start_connector"
        bl_label = "启动连接器"
        bl_description = "在 127.0.0.1 上监听，并生成一次性配对码"

        def execute(self, context):
            code = start_server(lambda: BlenderScene())
            self.report({"INFO"}, "配对码 %s（仅本次有效）" % code)
            return {"FINISHED"}

    class KANSHAN_OT_stop(Operator):
        bl_idname = "kanshan.stop_connector"
        bl_label = "停止并断开"
        bl_description = "停止监听，令牌立即失效"

        def execute(self, context):
            stop_server()
            self.report({"INFO"}, "连接器已停止，令牌已失效")
            return {"FINISHED"}

    class KANSHAN_PT_panel(Panel):
        bl_label = "看山·共进"
        bl_idname = "KANSHAN_PT_panel"
        bl_space_type = "VIEW_3D"
        bl_region_type = "UI"
        bl_category = "看山"

        def draw(self, context):
            col = self.layout.column()
            if _server is None:
                col.label(text="连接器未启动", icon="UNLINKED")
                col.operator("kanshan.start_connector", icon="PLAY")
            else:
                col.label(text="监听 127.0.0.1:%d" % BIND_PORT, icon="LINKED")
                if STATE.pairing_code:
                    box = col.box()
                    box.label(text="配对码 %s" % STATE.pairing_code, icon="LOCKED")
                    box.label(text="请在看山·共进中输入")
                col.label(
                    text="已配对" if STATE.token else "等待配对",
                    icon="CHECKMARK" if STATE.token else "TIME",
                )
                col.operator("kanshan.stop_connector", icon="X")

            col.separator()
            col.label(text="允许的方法（共 %d 个）" % len(METHOD_WHITELIST))
            for m in METHOD_WHITELIST:
                col.label(text="· %s" % m)
            col.separator()
            col.label(text="不提供任意脚本执行", icon="ERROR")

    _CLASSES = (KANSHAN_OT_start, KANSHAN_OT_stop, KANSHAN_PT_panel)

    def register():
        for c in _CLASSES:
            bpy.utils.register_class(c)

    def unregister():
        stop_server()
        for c in reversed(_CLASSES):
            bpy.utils.unregister_class(c)

else:

    def register():
        raise RuntimeError("本模块需在 Blender 内注册；独立运行请使用 --selftest")

    def unregister():
        pass


# ───────────────────────── 独立自检 ─────────────────────────

def _selftest():
    """不依赖 Blender，验证协议层与 Rust 侧行为一致。"""
    results = []

    def check(name, cond):
        results.append((name, bool(cond)))

    ORIGIN = "http://127.0.0.1:7429"
    scene = MockScene()
    STATE.pairing_code = "7429"
    STATE.token = None
    STATE.operations = {}

    def rpc(method, **kw):
        body = {"method": method, "protocol": PROTOCOL_VERSION, "origin": ORIGIN}
        body.update(kw)
        return handle(scene, json.dumps(body))

    # 未配对即拒绝
    check("未配对拒绝场景读取",
          rpc("get_scene_summary", token="x")["error_code"] == "NOT_PAIRED")

    # 配对
    p = rpc("pair", pairing_code="7429")
    check("配对成功", p.get("ok"))
    tok = p.get("token", "")
    check("令牌非空", len(tok) > 10)
    check("错误配对码被拒",
          handle(scene, json.dumps({
              "method": "pair", "protocol": PROTOCOL_VERSION,
              "origin": ORIGIN, "pairing_code": "0000"})).get("error_code") == "BAD_TOKEN")

    # 方法白名单
    for m in ("exec_python", "eval", "bpy_call"):
        r = handle(scene, json.dumps({
            "method": m, "protocol": PROTOCOL_VERSION, "origin": ORIGIN, "token": tok}))
        check("拒绝 %s" % m, r.get("error_code") == "METHOD_NOT_ALLOWED")

    # 未知字段
    check("拒绝未知字段",
          handle(scene, json.dumps({
              "method": "get_scene_summary", "protocol": PROTOCOL_VERSION,
              "origin": ORIGIN, "token": tok,
              "script": "import os"})).get("error_code") == "UNKNOWN_FIELD_REJECTED")

    # 非本机
    check("拒绝非本机 Origin",
          handle(scene, json.dumps({
              "method": "get_scene_summary", "protocol": PROTOCOL_VERSION,
              "origin": "http://evil.example.com",
              "token": tok})).get("error_code") == "BAD_ORIGIN")

    # 只读
    fp0 = fingerprint(scene.snapshot())
    s = rpc("get_scene_summary", token=tok)
    check("只读返回指纹", s["scene"]["fingerprint"] == fp0)
    check("只读无写入", len(scene.objects) == 1)

    # 参数边界
    for bad in ({"axis": "W", "count": 5, "spacing": 2.0},
                {"axis": "X", "count": 0, "spacing": 2.0},
                {"axis": "X", "count": 99999, "spacing": 2.0},
                {"axis": "X", "count": 5, "spacing": 0}):
        r = rpc("preview_duplicate_linear", token=tok, target="Cube.001", **bad)
        check("拒绝越界参数 %s" % bad, not r.get("ok"))

    # 预览零写入
    pv = rpc("preview_duplicate_linear", token=tok,
             axis="X", count=5, spacing=2.0, target="Cube.001")
    check("预览成功", pv.get("ok"))
    check("预览零写入", fingerprint(scene.snapshot()) == fp0)
    digest = pv["preview"]["preview_digest"]
    check("预览将新增 4 个", pv["preview"]["new_object_count"] == 4)
    check("预览总跨度 8", abs(pv["preview"]["total_span"] - 8.0) < 1e-9)

    # 未经预览的写入
    check("拒绝未预览写入",
          rpc("apply_duplicate_linear", token=tok, axis="X", count=5, spacing=2.0,
              target="Cube.001", operation_id="op-bad",
              preview_fingerprint="0" * 16).get("error_code") == "STALE_PREVIEW")

    # 执行
    op = "op-selftest-1"
    ap = rpc("apply_duplicate_linear", token=tok, axis="X", count=5, spacing=2.0,
             target="Cube.001", operation_id=op, preview_fingerprint=digest)
    check("执行成功", ap.get("ok"))
    check("差异与预览一致", ap.get("diff_matches_preview") is True)
    check("原对象保留", ap.get("source_preserved") is True)
    check("场景共 5 个对象", len(scene.objects) == 5)
    check("等距正确", all(
        abs(scene.find("Cube.001.dup%03d" % i)["loc"][0] - 2.0 * i) < 1e-9
        for i in range(1, 5)))

    # 幂等
    n = len(scene.objects)
    re = rpc("apply_duplicate_linear", token=tok, axis="X", count=5, spacing=2.0,
             target="Cube.001", operation_id=op, preview_fingerprint=digest)
    check("幂等重放标记", re.get("idempotent_replay") is True)
    check("幂等不重复写入", len(scene.objects) == n)

    # 恢复条件被破坏
    scene.find("Cube.001.dup002")["loc"][1] = 5.0
    bad_undo = rpc("apply_undo_duplicate", token=tok, operation_id=op)
    check("修改后拒绝一键撤销",
          bad_undo.get("error_code") == "RECOVERY_CONDITION_FAILED")
    check("拒绝时不删对象", len(scene.objects) == 5)
    check("提示手动恢复", bad_undo.get("manual_recovery") is True)

    # 还原后可恢复
    scene.find("Cube.001.dup002")["loc"][1] = 0.0
    un = rpc("apply_undo_duplicate", token=tok, operation_id=op)
    check("条件满足可恢复", un.get("ok"))
    check("只删本次复制体", un.get("removed_objects") == sorted(
        ["Cube.001.dup001", "Cube.001.dup002", "Cube.001.dup003", "Cube.001.dup004"]))
    check("回到执行前指纹", un.get("restored_to_before") is True)
    check("未用全局 Undo", un.get("used_global_undo") is False)
    check("场景回到 1 个对象", len(scene.objects) == 1)

    # 跨会话
    op2 = "op-selftest-2"
    pv2 = rpc("preview_duplicate_linear", token=tok,
              axis="Y", count=3, spacing=1.5, target="Cube.001")
    rpc("apply_duplicate_linear", token=tok, axis="Y", count=3, spacing=1.5,
        target="Cube.001", operation_id=op2,
        preview_fingerprint=pv2["preview"]["preview_digest"])
    old_tok = STATE.token
    STATE.end_session()
    p2 = rpc("pair", pairing_code="7429")
    check("重新配对换新令牌", p2["token"] != old_tok)
    check("跨会话拒绝恢复",
          rpc("apply_undo_duplicate", token=p2["token"], operation_id=op2
              ).get("error_code") == "RECOVERY_CONDITION_FAILED")

    # 日志脱敏
    joined = "\n".join(STATE.log)
    check("日志不含令牌", old_tok not in joined and p2["token"] not in joined)
    check("日志不含配对码", "7429" not in joined)

    # 输出
    passed = sum(1 for _, c in results if c)
    print("看山·共进 Blender 连接器 · 独立自检（无需 Blender）")
    print("协议 %s · 监听 %s:%d\n" % (PROTOCOL_VERSION, BIND_HOST, BIND_PORT))
    for name, c in results:
        print("  %s %s" % ("PASS" if c else "FAIL", name))
    print("\n%d / %d 通过" % (passed, len(results)))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    import sys

    if "--selftest" in sys.argv:
        raise SystemExit(_selftest())
    print(__doc__)
    print("提示：加 --selftest 运行独立自检。")
