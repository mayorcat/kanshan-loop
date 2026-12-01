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
  url: string;                     // 缺失时为空串
  author: { name: string; url: string | null; badge?: string | null } | null;  // 来源不返回主页链接；badge 为站内公开标识
  answeredAt: string | null;      // ISO 年月 YYYY-MM；缺失或非法为 null
  excerpt: string;                 // 原文片段，不得改写；缺失为空串
  excerptKind?: "located" | "summary";  // 缺省 located；summary 表示来源只有概述
  fetchedAt: string;               // 获取时间
  mode: "live" | "snapshot" | "user-url";
}

export interface ZhihuSource {
  searchAnswers(input: { query: string; limit: number }): Promise<ZhihuAnswerRef[]>;
}
```

## 适配器接线（Z4 拍板）

- TS 适配器只依赖注入项：`runner`（实时检索）、`snapshot`（人工核对快照）、`resolveUserUrl`（单条链接解析）、`cache`、`clock`。生产实现由 Rust 侧注入（CLI、文件缓存），T12 接线；Z4 测试全部 fixture，不触网。
- 错误类型 `ZhihuSourceError { code: "RATE_LIMITED" | "AUTH_REQUIRED" | "UPSTREAM" | "INVALID_USER_URL" }`；消息不含凭证、cookie 或完整本机路径。
- live 调用：先查当日缓存（key=`mode+query+limit+日期`），命中直接返回；未命中调 runner，成功后记录 `fetchedAt` 并写缓存。每次调用只请求一次，不自动重试。
- 限流/未授权：runner 抛对应错误码时，适配器降级 snapshot 并返回快照来源（`mode=snapshot`，界面标注快照日期）；无快照时抛明确错误，不得静默继续。
- user-url 模式：`query` 必须是知乎内容链接，经注入的 resolver 解析单条；非知乎链接或解析失败 → `INVALID_USER_URL`。
- 原始字段映射（`raw.ts`）：`ContentID` 或链接中的 answer 段作 `answerId`，链接中的 question 段作 `questionId`；回答时间优先取 `CreateTime`（发布时间），缺失回退 `EditTime`（最后编辑），按 Z3 映射细则转年月；`ContentText` 剥除高亮标记后作为 located 摘录；`AuthorBadgeText` 透传 badge；匿名「知乎用户」照用；`VoteUpCount` 不进入经验卡；无有效标识的条目丢弃。

## 字段映射与降级

| 经验卡要素 | 来源字段 | 缺失时 |
|---|---|---|
| 答主署名 | `author.name` + `author.url` | 标「作者信息不可用」，不猜 |
| 回答时间 | `answeredAt` | 标「时间未知」 |
| 适用条件 | 从正文抽取，抽不到则空 | 标「条件未说明」 |
| 原文链接 | `url` | 不可核验，降级为概述 |
| 定位摘录 | `excerpt` | 不得改写后冒充原文；缺失只展示概述并标注「概述」 |

## 映射细则（Z3 拍板）

- 匿名作者：来源把匿名展示为字符串「知乎用户」，视为有效署名原样展示；空名或纯空白名视为无效署名 → 「作者信息不可用」，不做默认填充。
- 作者主页链接：来源不返回该字段，`author.url` 允许为 null；空白或非 https 链接归一为 null，署名仍可展示。`author.badge`（站内公开标识）存在时透传（FR-28），缺失为 null。
- 摘录规范化：剥除高亮标记（`<em>` 大小写不敏感、允许属性）属规范化、不算改写；不截断、不摘要化，其余字符逐字保留；纯空白摘录视为缺失。
- 摘录来源：`excerptKind: "summary"` 表示来源只有概述 → 输出概述态、保留概述文本；缺省 `located` 才可作为答主原文。
- 时间：来源返回整数秒级 `CreateTime`（发布时间）与 `EditTime`（最后编辑）；回答时间优先 `CreateTime`、缺失回退 `EditTime`，映射为 `YYYY-MM`；缺失、非法、非整数或年份超出 1900—2100 → 「时间未知」。
- 原文链接：https 规范化并剥除 `utm_*` 追踪参数；空白或非法链接归一为 null，映射输出 `verifiable=false`，展示层必须按「不可核验」降级为概述，不得展示为可核验经验。
- 适用条件：来源无该字段；映射函数接收调用方提供的条件数组（未来由抽取器或用户补充），缺省走「条件未说明」。
- 互动数字（赞同、评论数）不进入经验卡。
- 时效提示由展示层依据回答时间与版本上下文生成，不在映射函数内。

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

## 建桌流水线（Z6）

- `src/core/build-table.ts` 注入 `ZhihuSource`、时钟与可选 `RoundtableStore`；模式由注入的来源适配器决定，默认 live，演示/断网显式使用 snapshot。
- 可核验来源按规范化 URL 去重；0 条 → 「没有可验证的做法」，不建桌、不提供执行入口；1—2 条 → 「先存为提示」并建议补充链接或改写关键词，不创建圆桌。
- ≥3 条 → 按作者分席（未知作者不合并），每席至少一条来源；`draft: true`，标注「AI 起草，未经桌主确认」，共识/分歧默认为空，不虚构。
- 原文摘录、作者、时间、链接原样进入卡片；条件未知保持未知；草稿确认前收藏与启用仍被仓库拒绝，单篇提示可收藏与反馈（反馈归 T13）。

## 未决

- 正文是否完整返回、是否需要分页取全文。
- 评论字段是否可用（决定 FR-29 能否从 P1 转正）。
