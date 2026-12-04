import { describe, expect, it } from "vitest";
import { createMemoryStore, type MemoryClock, type MemoryFactInput } from "../src/memory";

function fixedClock(): MemoryClock {
  let tick = 0;
  return {
    now: () => {
      tick += 1;
      return `2026-12-02T00:00:0${tick}.000Z`;
    },
    newId: () => {
      tick += 1;
      return `id-${tick}`;
    }
  };
}

function fact(overrides: Partial<MemoryFactInput> = {}): MemoryFactInput {
  return {
    factKey: "topology-preference",
    text: "本项目不改拓扑",
    layer: "project",
    scope: { kind: "project", projectId: "project-a" },
    sourceSessionId: "session-1",
    sourceTaskId: "task-1",
    ...overrides
  };
}

describe("T8a 候选与确认", () => {
  it("propose 只产生 pending，确认前不可召回或列出", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const candidate = store.propose(fact());

    expect(candidate).not.toBeNull();
    expect(candidate?.text).toBe("本项目不改拓扑");
    expect(store.list()).toEqual([]);
    expect(store.pending()).toHaveLength(1);
  });

  it("确认后才生成含来源与作用域的长期记忆", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const candidate = store.propose(fact());
    if (!candidate) throw new Error("candidate missing");

    const memory = store.confirm(candidate.candidateId);
    expect(memory.text).toBe("本项目不改拓扑");
    expect(memory.scope).toEqual({ kind: "project", projectId: "project-a" });
    expect(memory.sourceSessionId).toBe("session-1");
    expect(memory.sourceTaskId).toBe("task-1");
    expect(memory.confirmedAt).toBeTruthy();
    expect(memory.version).toBe(1);
    expect(store.pending()).toEqual([]);
    expect(store.list()).toEqual([memory]);
  });

  it("拒绝后记录指纹，同事实不再询问且不写入", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const candidate = store.propose(fact());
    if (!candidate) throw new Error("candidate missing");

    store.reject(candidate.candidateId);
    expect(store.list()).toEqual([]);
    expect(store.pending()).toEqual([]);
    expect(store.propose(fact())).toBeNull();
    expect(store.snapshot().dismissedFingerprints).toHaveLength(1);
  });

  it("敏感密钥与超长完整聊天被拒绝且不回显原文", () => {
    const store = createMemoryStore({ clock: fixedClock() });

    expect(() => store.propose(fact({ text: "sk-live-abcdefghijklmnop" }))).toThrowError(
      expect.objectContaining({ code: "SENSITIVE_MEMORY" })
    );
    expect(() =>
      store.propose(fact({ text: "-----BEGIN PRIVATE KEY-----abc" }))
    ).toThrowError(expect.objectContaining({ code: "SENSITIVE_MEMORY" }));
    const longChat = `${"聊天".repeat(80)}密码是 abc`;
    expect(() => store.propose(fact({ text: longChat }))).toThrowError(
      expect.objectContaining({ code: "SENSITIVE_MEMORY" })
    );
    expect(store.pending()).toEqual([]);
  });

  it("项目级记忆必须带 projectId，方法记忆必须带 ownerModule", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    expect(() =>
      store.propose(
        fact({
          layer: "project",
          scope: { kind: "global" }
        })
      )
    ).toThrowError(expect.objectContaining({ code: "INVALID_SCOPE" }));
    expect(() =>
      store.propose(
        fact({
          layer: "method",
          scope: { kind: "module", ownerModule: "" }
        })
      )
    ).toThrowError(expect.objectContaining({ code: "INVALID_SCOPE" }));
  });
});

describe("T8b 快照、召回与维护", () => {
  it("拒绝指纹可随快照恢复", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const candidate = store.propose(fact());
    if (!candidate) throw new Error("candidate missing");
    store.reject(candidate.candidateId);

    const restored = createMemoryStore({
      clock: fixedClock(),
      snapshot: store.snapshot()
    });
    expect(restored.propose(fact())).toBeNull();
  });

  it("同一作用域同键的新内容只生成更新候选，确认前旧记忆不变", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const first = store.propose(fact());
    if (!first) throw new Error("candidate missing");
    const old = store.confirm(first.candidateId);

    const update = store.propose(fact({ text: "本项目保持现有拓扑" }));
    expect(update?.action).toBe("update");
    expect(update?.previousMemoryId).toBe(old.memoryId);
    expect(store.list()[0]?.text).toBe("本项目不改拓扑");

    if (!update) throw new Error("update missing");
    const updated = store.confirm(update.candidateId);
    expect(updated.text).toBe("本项目保持现有拓扑");
    expect(updated.version).toBe(2);
    expect(updated.history).toEqual([old]);
  });

  it("快照恢复后已确认记忆可召回，项目记忆不跨项目", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const global = store.propose(
      fact({
        factKey: "blender-shortcut",
        text: "拓扑操作先备份",
        layer: "user",
        scope: { kind: "global" }
      })
    );
    const projectA = store.propose(
      fact({
        factKey: "project-rule",
        text: "A 项目不改拓扑",
        scope: { kind: "project", projectId: "project-a" }
      })
    );
    const projectB = store.propose(
      fact({
        factKey: "project-rule-b",
        text: "B 项目可以改拓扑",
        scope: { kind: "project", projectId: "project-b" }
      })
    );
    for (const candidate of [global, projectA, projectB]) {
      if (candidate) store.confirm(candidate.candidateId);
    }

    const restored = createMemoryStore({
      clock: fixedClock(),
      snapshot: store.snapshot()
    });
    const hits = restored.recall({
      query: "拓扑",
      sessionId: "session-2",
      projectId: "project-a"
    });
    expect(hits.map((hit) => hit.text)).toEqual(
      expect.arrayContaining(["拓扑操作先备份", "A 项目不改拓扑"])
    );
    expect(hits.map((hit) => hit.text)).not.toContain("B 项目可以改拓扑");
    expect(hits[0]).toEqual(
      expect.objectContaining({
        memoryId: expect.any(String),
        sourceSessionId: expect.any(String),
        confirmedAt: expect.any(String),
        scope: expect.anything()
      })
    );
  });

  it("召回最多 5 条，无命中返回空且不编造", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    for (let index = 0; index < 7; index += 1) {
      const candidate = store.propose(
        fact({
          factKey: `topology-${index}`,
          text: `拓扑习惯 ${index}`,
          layer: "user",
          scope: { kind: "global" }
        })
      );
      if (candidate) store.confirm(candidate.candidateId);
    }
    expect(
      store.recall({ query: "拓扑", sessionId: "session-1" })
    ).toHaveLength(5);
    expect(
      store.recall({ query: "完全无关", sessionId: "session-1" })
    ).toEqual([]);
  });

  it("仅本次忽略只影响当前会话且不删除记录", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const candidate = store.propose(
      fact({
        factKey: "topology-ignore",
        text: "改拓扑前备份",
        layer: "user",
        scope: { kind: "global" }
      })
    );
    if (!candidate) throw new Error("candidate missing");
    const memory = store.confirm(candidate.candidateId);

    store.ignoreForSession(memory.memoryId, "session-1");
    expect(store.recall({ query: "拓扑", sessionId: "session-1" })).toEqual([]);
    expect(store.recall({ query: "拓扑", sessionId: "session-2" })[0]?.memoryId).toBe(
      memory.memoryId
    );
    expect(store.list()).toHaveLength(1);
  });

  it("关键词与问题仅大小写不同时仍可召回", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const candidate = store.propose(
      fact({
        factKey: "interest.primary",
        text: "平时折腾：Blender",
        layer: "user",
        scope: { kind: "global" },
        keywords: ["blender"]
      })
    );
    if (!candidate) throw new Error("candidate missing");
    const memory = store.confirm(candidate.candidateId);

    const hits = store.recall({
      query: "Blender 里沿 X 轴复制 5 个，怎么做",
      sessionId: "session-1"
    });
    expect(hits.map((hit) => hit.memoryId)).toContain(memory.memoryId);
  });

  it("编辑保留历史与版本，删除和清空后不可召回", () => {
    const store = createMemoryStore({ clock: fixedClock() });
    const first = store.propose(fact());
    if (!first) throw new Error("candidate missing");
    const old = store.confirm(first.candidateId);

    const edited = store.edit(old.memoryId, "本项目保持低面数拓扑");
    expect(edited.version).toBe(2);
    expect(edited.history).toEqual([old]);
    expect(() => store.edit(old.memoryId, "password: abcdef")).toThrowError(
      expect.objectContaining({ code: "SENSITIVE_MEMORY" })
    );

    store.remove(old.memoryId);
    expect(store.list()).toEqual([]);
    expect(
      store.recall({
        query: "拓扑",
        sessionId: "session-1",
        projectId: "project-a"
      })
    ).toEqual([]);

    const second = store.propose(
      fact({ factKey: "temporary", text: "临时偏好" })
    );
    if (second) store.confirm(second.candidateId);
    store.clearAll();
    expect(store.list()).toEqual([]);
  });
});
