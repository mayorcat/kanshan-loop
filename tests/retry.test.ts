import { describe, expect, it } from "vitest";

import { MAX_CONNECT_ATTEMPTS, retryDelayMs } from "../src/core/retry";

describe("桌面壳连接重试", () => {
  it("退避时长递增并封顶 5 秒", () => {
    expect(retryDelayMs(0)).toBe(500);
    expect(retryDelayMs(1)).toBe(1000);
    expect(retryDelayMs(2)).toBe(2000);
    expect(retryDelayMs(3)).toBe(4000);
    expect(retryDelayMs(4)).toBe(5000);
    expect(retryDelayMs(99)).toBe(5000);
  });

  it("异常入参按 0 处理，重试次数有上限", () => {
    expect(retryDelayMs(-3)).toBe(500);
    expect(retryDelayMs(1.9)).toBe(1000);
    expect(MAX_CONNECT_ATTEMPTS).toBeGreaterThan(0);
    expect(MAX_CONNECT_ATTEMPTS).toBeLessThanOrEqual(10);
  });
});
