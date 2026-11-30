# 看山·共进 MVP · 可行性验证

验证范围：PRD 11-30 Go/No-Go 中最硬的阻塞项 **FR-19（Blender 受限连接器）** 与
**FR-20（线性等间距复制与限定恢复）**，附带 FR-09 幂等、9.1 状态机、FR-14 有效能力。

**不含** Tauri 桌面壳、模型调用、知乎接口、UI。这些是另外的验证项。

## 结论

| 验证项 | 结果 |
|---|---|
| Rust 任务内核编译 | 通过 |
| 验收断言 | 28 / 28 |
| 黄金路径 | 10 步全通 |
| 安全探测（攻击面） | 13 / 13 被拒，零写入 |
| Blender 插件独立自检 | 39 / 39 |
| 跨端一致性（Rust ↔ Python 真实 HTTP） | 19 / 19 |

**Go。** 连接器协议、预览—授权—执行—校验—恢复链路、写操作幂等在本机可实现，
且全部可复现验证。单次全量验证约 3 秒。

## 一键验证

```bash
cd mvp
python scripts/verify_all.py
```

分步运行：

```bash
cd kernel
cargo test                  # 28 条验收断言
cargo run -q                # 黄金路径（10 步）
cargo run -q -- probe       # 安全探测（13 条攻击面）

cd ../plugin
python blender_connector.py --selftest   # 39 条，无需 Blender

cd ..
python scripts/crosscheck.py             # 两端算法 + 真实 HTTP
```

## 结构

```
mvp/
├── kernel/                     Rust 任务内核（零外部依赖，仅标准库）
│   ├── src/json.rs             极简 JSON：重复键拒绝、深度限制、尾随输入拒绝
│   ├── src/scene.rs            场景模型与指纹（FNV-1a 64）
│   ├── src/protocol.rs         方法白名单、字段白名单、参数边界、预览计算
│   ├── src/host.rs             配对、令牌、operation 幂等账本、限定恢复、日志脱敏
│   ├── src/task.rs             任务状态机、事件去重、幂等升级、有效能力
│   ├── src/main.rs             黄金路径 / 安全探测驱动
│   └── tests/acceptance.rs     28 条验收断言
├── plugin/blender_connector.py Blender 插件（真实 bpy 适配 + Mock 场景 + HTTP 服务）
└── scripts/
    ├── crosscheck.py           跨端一致性校验
    └── verify_all.py           一键全量验证
```

## 验证了什么

### FR-19 白名单与拒绝

方法白名单只有五个（`pair` / `get_scene_summary` / `preview_duplicate_linear` /
`apply_duplicate_linear` / `apply_undo_duplicate`）。两端都用显式 `if/elif` 派发，
**没有 `exec` / `eval` / `getattr` 动态派发**，所以不存在「通用 bpy 转发」这条路径。

逐条被拒绝（Rust 与 Python 两端一致）：

| 攻击面 | 拒绝码 |
|---|---|
| `exec_python` / `eval` / `bpy_call` | `METHOD_NOT_ALLOWED` |
| 夹带 `"script": "import os"` | `UNKNOWN_FIELD_REJECTED` |
| `Origin: evil.example.com` / `192.168.1.9` | `BAD_ORIGIN` |
| 伪造令牌 / 未配对 | `BAD_TOKEN` / `NOT_PAIRED` |
| 协议版本不符 | `PROTOCOL_MISMATCH` |
| `count=100000` / `spacing=0` / `axis=W` | `OUT_OF_RANGE` |
| 对象名注入 `Cube.001'); import os;…` | `OUT_OF_RANGE`（名称不存在，不拼接执行） |
| 未经预览直接写入 | `STALE_PREVIEW` |
| 请求体 > 8 KiB | `REQUEST_TOO_LARGE` |

对象名注入那条值得单独说：因为对象以**不透明名称**传递、全程不拼接 Python，
特殊字符的唯一效果就是「这个名字在场景里不存在」，所以被参数校验挡掉，
而不是被当成代码执行。

### FR-20 预览 → 授权 → 执行 → 校验 → 恢复

- **预览零写入**：预览前后场景指纹必须相同，代码里有 `debug_assert` 和测试双重保证。
- **预览摘要绑定**：授权时固定 `preview_digest`，执行时重算比对。
  用户在确认前移动了原对象 → `STALE_PREVIEW`，拒绝写入。这挡住了「批准 A 执行 B」。
- **后置差异校验**：执行后比对 `added / removed / mutated` 必须恰好等于预览，
  否则**回滚并报错**，不宣告成功。
- **限定恢复三条件**：同一会话 + 操作日志完整 + 相关对象未被再次修改。
  - 条件满足 → 只删除本次 `operation_id` 标记的对象，回到执行前指纹，`used_global_undo: false`
  - 复制体被改动 → `RECOVERY_CONDITION_FAILED` + `manual_recovery: true`，一个对象都不删
  - Blender 重启后 → 同样拒绝，跨会话不承诺一键撤销

### FR-09 写操作幂等

`operation_id` 进持久化账本，状态流转 `PREPARED → EXECUTING → DONE → UNDO_DONE`。
同一 ID 重发三次，返回 `idempotent_replay: true`，场景对象数不变。
去重在**工具侧**，不依赖 UI。

### 9.1 状态机

非法转换一律拒绝，不静默修正：`DRAFT → RUNNING` 被拒（必须先预检）；
`CANCELLING → SUCCEEDED` 被拒；终态不得原地迁移，重试必须新建 attempt 且不继承旧授权。
终态忽略迟到事件，重复 `event_id` 与乱序旧序号都被去重。

### 日志脱敏

`logln` 在写入前替换令牌与配对码。测试逐行扫描日志，确认两者都不以明文出现。

## 过程中发现的一个真实缺陷

Rust 侧 FNV-1a 质数误写为 `0x1000000001b3`（多一个 0），正确值是 `0x100000001b3`。

这个错误**单端自测完全发现不了**：Rust 自己算指纹、自己比对，内部一致所以 28 条断言全绿。
只有把 Python 插件的指纹拿来比对才暴露——两端结果低 32 位完全相同、高 32 位不同
（因为两个质数的低 32 位相同）。

如果不做跨端校验就进入开发，后果是 `apply_duplicate_linear` **永远**返回
`STALE_PREVIEW`，而且报错信息会指向「场景被修改」这个完全错误的方向。
现已修正并加注释，`scripts/crosscheck.py` 作为回归防线。

## 已知缺口

1. **未在真实 Blender 中运行过。** `BlenderScene` 适配层按 `bpy.data` 具名 API 写成
   （`objects.get` / `copy()` / `collections.link` / `objects.remove`），
   但本机未安装 Blender，所以真实 `bpy` 路径只有静态审查，没有运行证据。
   `MockScene` 与 `BlenderScene` 实现同一接口，协议层对两者完全一致。
2. **令牌派生是确定性的**，便于测试复现。真实实现必须用 `secrets.token_hex`
   （插件端已这样做），Rust 侧需替换为 CSPRNG。
3. **未验证并发**。当前假定单连接串行请求。多请求并发下 `operation` 账本需要加锁。
4. **HTTP 而非 WebSocket**。PRD 提到 WebSocket 需校验 Origin；这里用 HTTP + 双重
   对端地址检查达到同等效果，若改用 WS 需重新验证握手阶段。
5. **本机构建需要补 `LIB` 路径**。见下。

## 本机构建说明

本机 VS 2026 Community 只装了 `onecore` 变体的 VC 运行库，缺常规桌面 `lib/x64`，
默认链接会报 `LNK1104: 无法打开文件 msvcrt.lib`。

`kernel/.cargo/config.toml` 显式补了三处库目录（VC onecore + SDK ucrt + SDK um），
只影响本 crate，不改系统环境变量。换机器构建时需把其中的 MSVC / SDK 版本号
改成该机实际版本，或安装「使用 C++ 的桌面开发」工作负载后删掉该文件。

## 对 PRD 的两点反馈

**FR-20 的「可逆」表述建议收紧。** 现在 PRD 写的是「同一 Blender 会话内、有完整操作日志、
原对象和复制体在执行后未发生额外变化」。实现时发现还缺一条：**预览与执行之间场景不得变化**。
否则用户可以在看完预览、点授权之前移动原对象，执行结果就会和他批准的内容不一致。
这条已经实现为 `STALE_PREVIEW`，建议补进 FR-20 正文和 RTM 的 TC-BLD-03。

**跨端算法一致性建议进 RTM。** 上面那个质数缺陷说明：Rust 宿主与 Python 插件只要
共享任何派生值（指纹、摘要、ID），就必须有跨端比对用例，单端测试一定漏。
建议在 03 的 15.2 增加一条 `TC-BLD-04：宿主与插件对同一场景的指纹与预览摘要必须一致`。
