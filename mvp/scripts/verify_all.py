"""一键跑完 MVP 的全部验证，返回非零即视为 No-Go。

用法：python scripts/verify_all.py
"""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

STEPS = [
    ("Rust 内核 · 编译", ["cargo", "build"], ROOT / "kernel"),
    ("Rust 内核 · 验收断言", ["cargo", "test"], ROOT / "kernel"),
    ("Rust 内核 · 黄金路径", ["cargo", "run", "-q"], ROOT / "kernel"),
    ("Rust 内核 · 安全探测", ["cargo", "run", "-q", "--", "probe"], ROOT / "kernel"),
    ("Blender 插件 · 独立自检", [sys.executable, "blender_connector.py", "--selftest"],
     ROOT / "plugin"),
    ("跨端一致性 · Rust ↔ Python", [sys.executable, "scripts/crosscheck.py"], ROOT),
]


def main():
    print("看山·共进 MVP · 完整验证\n")
    failed = []
    for name, cmd, cwd in STEPS:
        r = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True, timeout=600)
        mark = "PASS" if r.returncode == 0 else "FAIL"
        # 提取每步的结论行
        tail = [l for l in (r.stdout or "").strip().splitlines() if l.strip()]
        summary = tail[-1].strip() if tail else ""
        print("  %s  %-28s %s" % (mark, name, summary))
        if r.returncode != 0:
            failed.append((name, (r.stdout or "")[-1500:], (r.stderr or "")[-1500:]))

    if failed:
        print("\n失败详情：")
        for name, out, err in failed:
            print("\n--- %s ---" % name)
            if out:
                print(out)
            if err:
                print(err)
        print("\n结论：No-Go，上述项必须先修复。")
        return 1

    print("\n结论：Go。连接器协议、任务内核与限定恢复在本机可实现并可复现验证。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
