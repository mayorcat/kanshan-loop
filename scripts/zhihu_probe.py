# -*- coding: utf-8 -*-
"""知乎来源字段探针（Z2）。

用途：对真实搜索结果抽样，统计经验卡五要素所需字段的完整率。
安全：不读取、不打印任何凭证；只调用 CLI 并统计返回字段。
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_CLI = Path(os.environ.get("LOCALAPPDATA", "")) / "ZhihuCLI" / "current" / "zhihu-cli.exe"
CLI = Path(os.environ.get("ZHIHU_CLI", str(DEFAULT_CLI)))

FIELDS = ["AuthorName", "EditTime", "ContentText", "Url", "Title"]


@dataclass
class Report:
    query: str
    total: int = 0
    hits: dict[str, int] = field(default_factory=lambda: {f: 0 for f in FIELDS})
    has_badge: int = 0
    has_comments: int = 0
    error: str = ""

    @property
    def rate(self) -> float:
        if not self.total:
            return 0.0
        return min(self.hits[f] for f in FIELDS) / self.total


def run(query: str, count: int = 10) -> dict:
    if not CLI.exists():
        raise SystemExit(f"找不到 zhihu-cli：{CLI}\n请先安装，或用 ZHIHU_CLI 指定路径。")
    proc = subprocess.run(
        [str(CLI), "search", "zhihu", "--query", query, "--count", str(count)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    out = (proc.stdout or "").strip()
    if not out:
        return {"ok": False, "error": (proc.stderr or "空输出").strip()[:300]}
    try:
        return json.loads(out)
    except json.JSONDecodeError:
        return {"ok": False, "error": out[:300]}


def inspect(payload: dict, query: str) -> Report:
    rep = Report(query=query)
    items = ((payload.get("Data") or {}).get("Items")) or []
    if not items:
        rep.error = payload.get("Message") or payload.get("error", {}).get("message", "") or "无结果"
        return rep
    rep.total = len(items)
    for it in items:
        for f in FIELDS:
            v = it.get(f)
            if v not in (None, "", 0):
                rep.hits[f] += 1
        if it.get("AuthorBadgeText"):
            rep.has_badge += 1
        if it.get("CommentInfoList"):
            rep.has_comments += 1
    return rep


def render(reports: list[Report]) -> str:
    now = datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M")
    lines = [f"# 知乎来源字段验证（{now}）", ""]
    lines.append("| 查询 | 样本 | 作者 | 时间 | 摘要 | 链接 | 标题 | 认证 | 精选评论 | 最低完整率 |")
    lines.append("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for r in reports:
        if r.error:
            lines.append(f"| {r.query} | 0 | - | - | - | - | - | - | - | 失败：{r.error[:40]} |")
            continue
        h = r.hits
        lines.append(
            f"| {r.query} | {r.total} | {h['AuthorName']} | {h['EditTime']} | {h['ContentText']} | "
            f"{h['Url']} | {h['Title']} | {r.has_badge} | {r.has_comments} | {r.rate:.0%} |"
        )
    lines.append("")
    lines.append("> 判定：最低完整率 ≥ 90% 视为通过；70%—90% 需逐字段降级；< 70% 改用快照为主路径。")
    return "\n".join(lines)


def main() -> None:
    queries = sys.argv[1:] or ["Blender 细分曲面", "Word 公文排版"]
    payloads = []
    for q in queries:
        p = run(q)
        payloads.append((q, p))

    # 未授权的返回通常没有 Data/Items
    if payloads and all(not (p.get("Data") or {}).get("Items") for _, p in payloads):
        msg = payloads[0][1].get("Message") or payloads[0][1].get("error") or payloads[0][1]
        print("未取到结果，可能是 CLI 未授权或配额不足：")
        print(json.dumps(msg, ensure_ascii=False)[:400])
        print("\n先运行：zhihu-cli auth status --verify")
        return

    reports = [inspect(p, q) for q, p in payloads]
    text = render(reports)
    print(text)
    out = Path("docs/来源验证.md")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text + "\n", encoding="utf-8")
    print(f"\n已写入 {out}")


if __name__ == "__main__":
    main()
