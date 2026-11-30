"""跨端一致性校验：Rust 内核 ↔ Python 插件

验证两件事：
1. 指纹与预览摘要算法在两端完全一致（否则 apply 永远会被判为 STALE_PREVIEW）
2. 插件的 HTTP 服务真的只接受本机、只接受白名单方法

用法：python scripts/crosscheck.py
"""

import json
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "plugin"))

import blender_connector as bc  # noqa: E402

PORT = 7431
ORIGIN = "http://127.0.0.1:%d" % PORT
URL = "http://127.0.0.1:%d/rpc" % PORT

results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))


def rpc(payload, origin_header=None):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(URL, data=data,
                                 headers={"Content-Type": "application/json"})
    if origin_header:
        req.add_header("Origin", origin_header)
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode("utf-8"))


def main():
    # ---- 1. 算法一致性：两端对同一场景必须算出同一指纹 ----
    scene = bc.MockScene()
    py_fp = bc.fingerprint(scene.snapshot())

    rust_out = subprocess.run(
        ["cargo", "run", "-q"],
        cwd=str(ROOT / "kernel"),
        capture_output=True, text=True, timeout=300,
    )
    if rust_out.returncode != 0:
        print("Rust 内核运行失败：")
        print(rust_out.stderr[-2000:])
        return 1

    rust_text = rust_out.stdout
    # 从 Rust 输出里提取初始指纹与预览摘要
    rust_fp = None
    rust_digest = None
    for line in rust_text.splitlines():
        if "场景对象 1 个 · 指纹" in line:
            rust_fp = line.split("指纹")[1].strip()
        if "预览摘要" in line:
            rust_digest = line.split("预览摘要")[1].split("·")[0].strip()

    check("Rust 输出含初始指纹", rust_fp is not None, str(rust_fp))
    check("两端场景指纹一致", rust_fp == py_fp, "rust=%s py=%s" % (rust_fp, py_fp))

    pv, err = bc.build_preview(scene, {"axis": "X", "count": 5,
                                       "spacing": 2.0, "target": "Cube.001"})
    assert err is None, err
    py_digest = pv["preview_digest"]
    check("两端预览摘要一致", rust_digest == py_digest,
          "rust=%s py=%s" % (rust_digest, py_digest))

    # ---- 2. 真实 HTTP 服务行为 ----
    live = bc.MockScene()
    bc.STATE.token = None
    bc.STATE.operations = {}
    code = bc.start_server(lambda: live, port=PORT)
    try:
        check("服务已启动并给出配对码", bool(code) and len(code) == 4)

        r = rpc({"method": "get_scene_summary", "protocol": bc.PROTOCOL_VERSION,
                 "origin": ORIGIN, "token": "x"})
        check("HTTP 未配对被拒", r.get("error_code") == "NOT_PAIRED")

        p = rpc({"method": "pair", "protocol": bc.PROTOCOL_VERSION,
                 "origin": ORIGIN, "pairing_code": code})
        check("HTTP 配对成功", p.get("ok"))
        tok = p.get("token", "")

        r = rpc({"method": "exec_python", "protocol": bc.PROTOCOL_VERSION,
                 "origin": ORIGIN, "token": tok})
        check("HTTP 拒绝任意脚本", r.get("error_code") == "METHOD_NOT_ALLOWED")

        r = rpc({"method": "get_scene_summary", "protocol": bc.PROTOCOL_VERSION,
                 "origin": "http://evil.example.com", "token": tok})
        check("HTTP 拒绝非本机 Origin", r.get("error_code") == "BAD_ORIGIN")

        r = rpc({"method": "get_scene_summary", "protocol": bc.PROTOCOL_VERSION,
                 "origin": ORIGIN, "token": tok})
        check("HTTP 只读成功", r.get("ok"))
        http_fp = r["scene"]["fingerprint"]
        check("HTTP 指纹与本地一致", http_fp == py_fp,
              "http=%s py=%s" % (http_fp, py_fp))

        pv2 = rpc({"method": "preview_duplicate_linear",
                   "protocol": bc.PROTOCOL_VERSION, "origin": ORIGIN, "token": tok,
                   "axis": "X", "count": 5, "spacing": 2.0, "target": "Cube.001"})
        check("HTTP 预览成功", pv2.get("ok"))
        d = pv2["preview"]["preview_digest"]
        check("HTTP 摘要与 Rust 一致", d == rust_digest,
              "http=%s rust=%s" % (d, rust_digest))
        check("HTTP 预览零写入", len(live.objects) == 1)

        ap = rpc({"method": "apply_duplicate_linear",
                  "protocol": bc.PROTOCOL_VERSION, "origin": ORIGIN, "token": tok,
                  "axis": "X", "count": 5, "spacing": 2.0, "target": "Cube.001",
                  "operation_id": "op-http-1", "preview_fingerprint": d})
        check("HTTP 执行成功", ap.get("ok"))
        check("HTTP 执行后 5 个对象", len(live.objects) == 5)
        check("HTTP 差异与预览一致", ap.get("diff_matches_preview") is True)

        un = rpc({"method": "apply_undo_duplicate",
                  "protocol": bc.PROTOCOL_VERSION, "origin": ORIGIN, "token": tok,
                  "operation_id": "op-http-1"})
        check("HTTP 限定恢复成功", un.get("ok"))
        check("HTTP 恢复后 1 个对象", len(live.objects) == 1)

        r = rpc({"method": "pair", "protocol": bc.PROTOCOL_VERSION,
                 "origin": ORIGIN, "pairing_code": code})
        # GET 必须被拒
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/rpc" % PORT, timeout=5) as g:
                got = json.loads(g.read().decode())
                check("GET 被拒", False, str(got))
        except urllib.error.HTTPError as e:
            body = json.loads(e.read().decode())
            check("GET 被拒", body.get("error_code") == "METHOD_NOT_ALLOWED")
    finally:
        bc.stop_server()

    passed = sum(1 for _, c, _ in results if c)
    print("看山·共进 MVP · 跨端一致性校验")
    print("Rust 内核 ↔ Python 插件（真实 HTTP，仅 127.0.0.1:%d）\n" % PORT)
    for name, c, detail in results:
        line = "  %s %s" % ("PASS" if c else "FAIL", name)
        if not c and detail:
            line += "  <- %s" % detail
        print(line)
    print("\n%d / %d 通过" % (passed, len(results)))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
