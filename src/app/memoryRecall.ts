import type { MemoryLayer, MemoryRecallHit, MemoryScope } from "../memory";

export function scopeLabel(scope: MemoryScope): string {
  switch (scope.kind) {
    case "global":
      return "全局";
    case "project":
      return `项目 ${scope.projectId}`;
    case "module":
      return `模块 ${scope.ownerModule}`;
  }
}

export function layerLabel(layer: MemoryLayer): string {
  switch (layer) {
    case "user":
      return "用户画像";
    case "project":
      return "项目约定";
    case "method":
      return "做法经验";
  }
}

export function buildMemoryContext(hits: readonly MemoryRecallHit[]): string {
  if (hits.length === 0) return "";
  const lines = hits.map(
    (hit) =>
      `- ${hit.text}（作用范围：${scopeLabel(hit.scope)}；来源会话：${hit.sourceSessionId}；确认时间：${hit.confirmedAt}）`
  );
  return [
    "以下是用户已确认的记忆，请据此回答；不要编造未提供的偏好，也不要声称记忆里没有的内容：",
    ...lines
  ].join("\n");
}

export function mergeContext(experience: string, memory: string): string {
  return memory.length === 0 ? experience : `${experience}\n\n${memory}`;
}
