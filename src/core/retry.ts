/** 桌面壳连接的重试上限与退避时长；超出上限后停止重试，等窗口再次获得焦点时重新拉取。 */
export const MAX_CONNECT_ATTEMPTS = 8;

export function retryDelayMs(attempt: number): number {
  const safe = Math.max(0, Math.floor(attempt));
  return Math.min(500 * 2 ** safe, 5000);
}
