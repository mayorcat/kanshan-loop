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
