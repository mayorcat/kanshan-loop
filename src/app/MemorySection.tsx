import { useEffect, useRef, useState } from "react";

import { layerLabel, scopeLabel } from "./memoryRecall";
import type { MemoryView } from "./useMemory";

interface MemorySectionProps {
  readonly memory: MemoryView;
}

export function MemorySection({ memory }: MemorySectionProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const keepRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (confirmClear) keepRef.current?.focus();
  }, [confirmClear]);

  const startEdit = (memoryId: string, text: string) => {
    setEditingId(memoryId);
    setDraft(text);
  };

  const saveEdit = () => {
    if (!editingId) return;
    if (memory.edit(editingId, draft)) {
      setEditingId(null);
      setDraft("");
    }
  };

  const hasAny = memory.pending.length > 0 || memory.items.length > 0;

  return (
    <section className="tool-drawer-section">
      <h3>记忆</h3>
      <p className="tool-note">
        待确认 {memory.pending.length} 条 · 已确认 {memory.items.length} 条
      </p>
      {memory.notice ? (
        <p className="tool-note" role="status">
          {memory.notice}
        </p>
      ) : null}
      {memory.persistFailed ? (
        <p className="tool-note warn">本次记忆未保存</p>
      ) : null}

      {memory.pending.length > 0 ? (
        <ul className="tool-memory-list">
          {memory.pending.map((candidate) => (
            <li key={candidate.candidateId} className="tool-memory-item">
              <p className="tool-memory-text">{candidate.text}</p>
              <p className="tool-memory-meta">
                {layerLabel(candidate.layer)} · {scopeLabel(candidate.scope)} ·{" "}
                {candidate.action === "update" ? "更新已有记忆" : "新记忆"}
              </p>
              <div className="tool-drawer-actions">
                <button
                  type="button"
                  className="tool-btn primary"
                  onClick={() => memory.confirm(candidate.candidateId)}
                >
                  确认
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => memory.reject(candidate.candidateId)}
                >
                  拒绝
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {memory.items.length > 0 ? (
        <ul className="tool-memory-list">
          {memory.items.map((item) => (
            <li key={item.memoryId} className="tool-memory-item">
              {editingId === item.memoryId ? (
                <>
                  <textarea
                    className="tool-memory-input"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    aria-label="修改记忆内容"
                    rows={3}
                  />
                  <div className="tool-drawer-actions">
                    <button
                      type="button"
                      className="tool-btn primary"
                      onClick={saveEdit}
                    >
                      保存修改
                    </button>
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => setEditingId(null)}
                    >
                      返回
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="tool-memory-text">{item.text}</p>
                  <p className="tool-memory-meta">
                    {layerLabel(item.layer)} · {scopeLabel(item.scope)} · 来源会话{" "}
                    {item.sourceSessionId} · 确认于 {item.confirmedAt.slice(0, 10)} · 第{" "}
                    {item.version} 版
                  </p>
                  <div className="tool-drawer-actions">
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => startEdit(item.memoryId, item.text)}
                    >
                      修改
                    </button>
                    <button
                      type="button"
                      className="tool-btn"
                      onClick={() => memory.remove(item.memoryId)}
                    >
                      删除
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {hasAny ? (
        confirmClear ? (
          <div className="tool-confirm" role="alertdialog" aria-label="确认清空记忆">
            <p>将清除全部已确认记忆与待确认候选，无法恢复。</p>
            <div className="tool-drawer-actions">
              <button
                type="button"
                className="tool-btn danger"
                onClick={() => {
                  memory.clearAll();
                  setConfirmClear(false);
                }}
              >
                确认清空记忆
              </button>
              <button
                type="button"
                className="tool-btn"
                ref={keepRef}
                onClick={() => setConfirmClear(false)}
              >
                返回
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="tool-btn"
            onClick={() => setConfirmClear(true)}
          >
            清空记忆
          </button>
        )
      ) : null}
    </section>
  );
}
