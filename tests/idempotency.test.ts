import { describe, expect, it } from "vitest";
import { upgradeKey } from "../src/core/idempotency";

describe("upgradeKey", () => {
  it("同样的输入必须得到同一个键", () => {
    const a = upgradeKey({ sessionId: "s1", messageId: "m1", moduleVersion: "1.2.0" });
    const b = upgradeKey({ sessionId: "s1", messageId: "m1", moduleVersion: "1.2.0" });
    expect(a).toBe(b);
  });

  it("模块版本不同则视为不同的升级", () => {
    const a = upgradeKey({ sessionId: "s1", messageId: "m1", moduleVersion: "1.2.0" });
    const b = upgradeKey({ sessionId: "s1", messageId: "m1", moduleVersion: "1.3.0" });
    expect(a).not.toBe(b);
  });

  it("消息不同则键不同", () => {
    const a = upgradeKey({ sessionId: "s1", messageId: "m1", moduleVersion: "1.2.0" });
    const b = upgradeKey({ sessionId: "s1", messageId: "m2", moduleVersion: "1.2.0" });
    expect(a).not.toBe(b);
  });

  it("缺少必填字段直接抛错，不生成兜底键", () => {
    expect(() => upgradeKey({ sessionId: "", messageId: "m1", moduleVersion: "1.2.0" })).toThrow(
      /sessionId/
    );
    expect(() => upgradeKey({ sessionId: "s1", messageId: "", moduleVersion: "1.2.0" })).toThrow(
      /messageId/
    );
    expect(() => upgradeKey({ sessionId: "s1", messageId: "m1", moduleVersion: "" })).toThrow(
      /moduleVersion/
    );
  });
});
