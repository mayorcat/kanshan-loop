# 任务清单：002-zhihu-source

规则：每个任务只改 1—2 个目录、能独立验证、有明确验收命令。
红灯不进入下一任务；连续两轮修不好就回滚重写规格。

---

## Z1 安装 CLI 并确认状态

- 范围：本机环境（不写入仓库）
- 产出：`zhihu-cli` 可执行，版本满足最低要求
- 验收：`run.ps1 status` → `installed=true`，版本 ≥ 0.6.1
- 禁止：把安装路径或凭证写进仓库
- Route：轻量
- **状态：已完成 2026-12-01**　v0.6.3 / `C:\Users\24311\AppData\Local\ZhihuCLI\current\zhihu-cli.exe`

## Z2 字段抽样验证

- 范围：`scripts/zhihu_probe.py`、`docs/来源验证.md`
- 产出：对 10 条真实回答抽样，输出作者/时间/正文/链接的完整率
- 验收：报告写明完整率与缺失项，结论可复现
- 禁止：把 Secret 或完整 cookie 写进报告；不得伪造样本
- Route：轻量
- 依赖：Access Secret 已配置（2026-12-01，系统安全存储）
- **进展 2026-12-01**：官方 API 文档已确认返回 `AuthorName`、`EditTime`、`ContentText`、`Url`、`CommentInfoList`；探针脚本 `scripts/zhihu_probe.py` 就绪，未授权时正确返回 `AUTH_REQUIRED`
- **状态：已完成 2026-12-01**　两组查询各 10 条全字段命中，最低完整率 100%（`docs/来源验证.md`）→ 主路径 live；首次运行曾触发限流，Z4 必须实现限流降级 snapshot。约消耗 3 次知乎搜索额度（日配额 10）。

## Z3 映射与降级规则

- 范围：`src/adapters/zhihu/mapping.ts`、`tests/zhihu-mapping.test.ts`
- 产出：`ZhihuAnswerRef` → 经验卡五要素的纯函数，含四种缺失分支：缺作者、缺时间、缺条件、缺链接（另含摘录缺失→概述态）
- 验收：`pnpm test -- zhihu-mapping`（每个缺失分支一个用例）
- 禁止：缺失时填空串或默认值；改写摘录
- Route：标准
- **状态：已完成 2026-12-01**　映射＋四种缺失分支与概述来源落地（`fb87bb2`/`a9cf3a5`）；`pnpm gate` 79 单测全绿。复核后补齐：非法/空白时间、URL https 校验与 verifiable、空白作者名、带属性/大写 `<em>`、纯空白摘录、summary 概述来源、站内标识透传。

## Z4 适配器与缓存

- 范围：`src/adapters/zhihu/{index,cache,raw}.ts`、`tests/zhihu-source.test.ts`
- 产出：`ZhihuSource` 三种模式实现；缓存按 `mode+query+limit` 分日存放
- 验收：`pnpm test -- zhihu-source`（fixture，不触网）
- 禁止：适配器直接读凭证文件；错误信息回显凭证
- Route：标准
- 说明：TS 适配器只依赖注入的 runner/snapshot/resolver/cache/clock；生产实现（CLI 调用、文件缓存）由 Rust 侧注入，T12 接线；限流/未授权在适配器层降级 snapshot，不重试、不静默继续。
- **状态：已完成 2026-12-01**　三模式适配器、当日缓存与限流降级落地（`bd06f0f` 规格、`8c037e0`/`17ef0ec`/`c183107` 实现与用例）；`pnpm gate` 96 单测全绿；文件缓存与 CLI runner 由 Rust 侧注入（T12）。

## Z5 快照与契约测试

- 范围：`tests/fixtures/zhihu/*.json`、`tests/zhihu.contract.test.ts`
- 产出：一份人工核对过的快照 + 契约测试
- 验收：`pnpm gate` 全绿；快照来源在界面标注为「快照」
- 禁止：把快照说成实时；提交抓取到的用户隐私数据
- Route：标准
- **状态：已完成 2026-12-01**　3 条公开结果的核对快照（`tests/fixtures/zhihu/blender-copy.json`）＋来源契约测试（`tests/zhihu.contract.test.ts`）；`pnpm gate` 104 单测全绿；人工核对记录见 `docs/来源快照.md`（AI 初核，建议抽查 3 条链接）；快照条数满足建桌 ≥3 门槛。

## Z6 接入建桌流水线

- 范围：`src/core/build-table.ts`、`tests/build-table.test.ts`
- 产出：建桌时按 Z2 结论选择模式；字段不足按 FR-48 明说；1—2 条只存提示，≥3 条才生成草稿圆桌
- 验收：`pnpm test -- build-table`（不足 3 条来源时拒绝建桌）
- 禁止：用模型生成内容补足席位；未知作者合并占席；草稿确认前收藏或启用；摘要冒充定位原文；重复建桌覆盖既有内容
- Route：标准
- 说明：纯 TS 流水线，注入 ZhihuSource/时钟/RoundtableStore；真实链接解析与持久化归 T12，反馈与草稿编辑归 T13。
- **状态：已完成 2026-12-01**　空来源明说、单篇/两篇提示、≥3 条草稿分席、URL 去重、未知作者不合并与草稿权限边界落地；复核补齐空白作者、超过 8 席、摘要排除、重复建桌冲突与字段路径；`pnpm gate` 165 单测全绿。002 六项全部完成。

---

## 停止规则

1. 同一任务连续两轮测试仍红 → 回滚该任务提交，重写规格或拆任务。
2. 单任务 diff 超过 400 行 → 立即拆分，不合并。
3. 任何“为了让测试过而改测试” → 直接判定失败。
4. Z2 若完整率低于 7/10 → 停止接入，改为 `snapshot` 主路径，并同步修改 `docs/00` 的待决 Q-01。
