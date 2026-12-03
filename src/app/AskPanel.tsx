import { useRef, type KeyboardEvent } from "react";

import { errorText } from "../chat/errors";
import type { LiveChatView } from "../chat/useLiveChat";

interface AskPanelProps {
  readonly chat: LiveChatView;
  readonly contextLabel: string | null;
  readonly canProcess: boolean;
  readonly onProcess: () => void;
  readonly onOpenSettings: () => void;
}

export function AskPanel({
  chat,
  contextLabel,
  canProcess,
  onProcess,
  onOpenSettings
}: AskPanelProps) {
  const composing = useRef(false);
  const configured = chat.model?.configured === true;

  const submit = () => {
    if (composing.current) return;
    onProcess();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      !composing.current
    ) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <section className="tool-ask" aria-label="提问">
      <textarea
        className="tool-ask-input"
        value={chat.draft}
        onChange={(event) => chat.setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        placeholder="说说你卡在哪，或直接搜经验"
        aria-label="提问或搜索经验"
        rows={3}
      />
      <div className="tool-ask-bar">
        <span className="tool-ask-hint">
          {configured
            ? contextLabel
              ? `依据：${contextLabel}`
              : canProcess
                ? "回车处理 · Shift+回车换行"
                : "没有匹配的经验"
            : "未配置模型"}
        </span>
        {!configured ? (
          <button type="button" className="tool-link" onClick={onOpenSettings}>
            打开设置
          </button>
        ) : null}
        {chat.busy ? (
          <button
            type="button"
            className="tool-btn"
            onClick={() => void chat.cancel()}
          >
            停止
          </button>
        ) : (
          <button
            type="button"
            className="tool-btn primary"
            onClick={submit}
            disabled={
              !chat.canSend || !canProcess || chat.draft.trim().length === 0
            }
          >
            让看山处理
          </button>
        )}
      </div>
      {chat.messages.length > 0 ? (
        <div className="tool-thread" aria-live="polite">
          {chat.messages.slice(-4).map((message) => (
            <article key={message.messageId} className={`tool-msg ${message.role}`}>
              <span className="tool-msg-role">
                {message.role === "user" ? "你" : "看山 · 模型处理"}
              </span>
              <p>
                {message.text || (message.status === "streaming" ? "…" : "")}
              </p>
              {message.status === "error" ? (
                <span className="tool-msg-error">
                  {errorText(message.errorCode)}
                </span>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
      {chat.errorCode ? (
        <p className="tool-error" role="alert">
          {errorText(chat.errorCode)}
        </p>
      ) : null}
    </section>
  );
}
