# 技术设计：002-zhihu-source

## 三种模式

| 模式 | 数据来自 | 何时用 | 界面标注 |
|---|---|---|---|
| `live` | 官方 CLI / Open Platform | 已授权且联网 | 实时 |
| `snapshot` | 仓库内固定 JSON（人工核对） | 演示、断网、限流 | 快照 · 获取于某日 |
| `user-url` | 用户粘贴的链接解析 | 单条补充 | 用户提供 |

切换由配置项决定，不允许界面自行猜测；三种模式共用同一个 `SourceAdapter` 接口。

## 接口

```ts
export interface ZhihuAnswerRef {
  answerId: string;
  questionId: string;
  url: string;
  author: { name: string; url: string } | null;
  answeredAt: string | null;      // ISO 年月即可
  excerpt: string;                 // 原文片段，不得改写
  fetchedAt: string;               // 获取时间
  mode: "live" | "snapshot" | "user-url";
}

export interface ZhihuSource {
  searchAnswers(input: { query: string; limit: number }): Promise<ZhihuAnswerRef[]>;
}
```

## 字段映射与降级

| 经验卡要素 | 来源字段 | 缺失时 |
|---|---|---|
| 答主署名 | `author.name` + `author.url` | 标「作者信息不可用」，不猜 |
| 回答时间 | `answeredAt` | 标「时间未知」 |
| 适用条件 | 从正文抽取，抽不到则空 | 标「条件未说明」 |
| 原文链接 | `url` | 不可核验，降级为概述 |
| 定位摘录 | `excerpt` | 不得改写后冒充原文 |

## 凭证与配额

- CLI 把凭证存在用户目录，**仓库内不得出现任何 Secret、token、cookie**。
- 适配器不读凭证文件，只调用 CLI；错误信息里禁止回显凭证。
- 每次 `live` 调用记录 `fetchedAt`，同一天同一 query 命中缓存则不重复请求。
- 配额耗尽时抛明确错误，由上层降级到 `snapshot`，不得静默继续。

## 缓存

- 缓存键：`mode + query + limit`。
- 存储：本地 JSON，按日期分文件，便于人工核对。
- 不缓存用户私有数据（本人创作、收藏）。

## 测试

- 契约测试：用固定 fixture 验证映射与降级（不触网）。
- 抽样验证脚本：`scripts/zhihu_probe.py`，输出字段完整率报告，**结果写入 `docs/` 或变更记录，不提交凭证**。

## 未决

- 正文是否完整返回、是否需要分页取全文。
- 评论字段是否可用（决定 FR-29 能否从 P1 转正）。
