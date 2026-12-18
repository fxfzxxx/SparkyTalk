"use client";

import { useEffect, useRef, useState } from "react";
import {
  COMMAND_STEPS,
  EMPTY_LIVE,
  TRACE_LABEL,
  describeAction,
  describeProgress,
  describeStats,
  progressStep,
  reduceLive,
  type CommandLive,
  type CommandProposal,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";

type Status = "pending" | "superseded" | "confirmed" | "rejected";

interface Turn {
  transcript: string;
  proposal?: CommandProposal;
  status?: Status;
  error?: string;
}

/** Seconds since mount, refreshed 10× a second. */
function useElapsed() {
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  return (now - started) / 1000;
}

/** Live view of the model at work: steps, context, reasoning, references and raw output. */
function AiConsole({ live }: { live: CommandLive }) {
  const elapsed = useElapsed();
  const step = progressStep(live.progress);
  const thinkingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    thinkingRef.current?.scrollTo({ top: thinkingRef.current.scrollHeight });
  }, [live.thinking]);
  const chars = live.thinking.length + live.output.length;
  const writing = live.progress?.stage === "writing";

  return (
    <div className="ai-console" role="status" aria-live="polite" aria-label="AI 正在处理">
      <div className="ai-head">
        <span className="ai-dot" aria-hidden />
        <span className="ai-brand">SPARKY·AI</span>
        <span className="ai-dim">
          {live.meta ? `${live.meta.model} · effort ${live.meta.effort}` : "连接中"}
          {live.meta && live.meta.turns > 1 ? ` · 第 ${live.meta.turns} 轮对话` : ""}
        </span>
        <span className="ai-clock">{elapsed.toFixed(1)}s</span>
      </div>

      <ol className="ai-steps">
        {COMMAND_STEPS.map((s, i) => (
          <li key={s.stage} className={i < step ? "done" : i === step ? "active" : ""}>
            <span className="ai-step-mark" aria-hidden>
              {i < step ? "✓" : i === step ? "◉" : "○"}
            </span>
            {s.label}
          </li>
        ))}
      </ol>

      {live.meta && (
        <p className="ai-line">
          <span className="ai-key">上下文</span> {live.meta.employees} 名员工 · {live.meta.sites} 个工地 ·{" "}
          {live.meta.rooms} 个房间已载入
        </p>
      )}

      <div className="ai-block">
        <span className="ai-key">推理过程</span>
        <div className="ai-thinking" ref={thinkingRef}>
          {live.thinking || (step >= 1 ? "等待模型的推理摘要…" : "")}
          {!writing && step >= 1 && <span className="ai-caret" aria-hidden />}
        </div>
      </div>

      {live.traces.length > 0 && (
        <div className="ai-block">
          <span className="ai-key">实体匹配</span>
          <ul className="ai-traces">
            {live.traces.map((t, i) => (
              <li key={i}>
                <span className="ai-tag">{TRACE_LABEL[t.kind]}</span> “{t.spoken}” →{" "}
                {t.matched ? <b>{t.matched}</b> : <span className="ai-miss">未匹配，待确认</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {live.output && (
        <div className="ai-block">
          <span className="ai-key">输出流</span>
          <code className="ai-output">
            {live.output.slice(-260)}
            <span className="ai-caret" aria-hidden />
          </code>
        </div>
      )}

      <p className="ai-foot">
        <span>{live.progress ? describeProgress(live.progress) : "正在发送…"}</span>
        <span className="ai-dim">
          已接收 {chars.toLocaleString("en-NZ")} 字符
          {elapsed > 0.5 && chars ? ` · ${Math.round(chars / elapsed)} 字符/秒` : ""}
        </span>
      </p>
    </div>
  );
}

/**
 * Talk to the AI → proposal → confirm. Replies continue the same conversation:
 * corrections ("不对，是二楼"), answers, or a tap on one of the AI's option buttons.
 * Nothing is saved until the user presses 确认.
 */
export function CommandBox({ onApplied }: { onApplied?: () => void }) {
  const [text, setText] = useState("");
  const [thread, setThread] = useState<Turn[]>([]);
  const [live, setLive] = useState<CommandLive | null>(null);
  const [busy, setBusy] = useState(false);

  const last = thread[thread.length - 1];
  const open = last?.proposal && last.status === "pending" ? last.proposal : null;

  async function send(message: string) {
    const transcript = message.trim();
    if (!transcript || busy) return;
    // A reply continues the open proposal; otherwise this starts a new conversation.
    const parentId = open?.proposalId;
    setThread((t) => [
      ...(parentId ? t.map((turn) => (turn.status === "pending" ? { ...turn, status: "superseded" as const } : turn)) : []),
      { transcript },
    ]);
    setText("");
    setBusy(true);
    setLive(EMPTY_LIVE);
    try {
      const proposal = await api.commandStream(transcript, (e) => setLive((s) => reduceLive(s ?? EMPTY_LIVE, e)), parentId);
      setThread((t) => t.map((turn, i) => (i === t.length - 1 ? { ...turn, proposal, status: "pending" } : turn)));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      setThread((t) =>
        t.map((turn, i) =>
          i === t.length - 1
            ? { ...turn, error }
            : // The earlier answer is still open when the follow-up failed.
              turn.proposal?.proposalId === parentId
              ? { ...turn, status: "pending" }
              : turn,
        ),
      );
    } finally {
      setBusy(false);
      setLive(null);
    }
  }

  async function resolve(kind: "confirm" | "reject") {
    if (!open) return;
    setBusy(true);
    try {
      if (kind === "confirm") await api.confirmCommand(open.proposalId);
      else await api.reject(open.proposalId);
      setThread((t) => t.map((turn) => (turn.proposal === open ? { ...turn, status: kind === "confirm" ? "confirmed" : "rejected" } : turn)));
      if (kind === "confirm") onApplied?.();
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      setThread((t) => t.map((turn) => (turn.proposal === open ? { ...turn, error } : turn)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>一句话安排</h2>

      {thread.length > 0 && (
        <div className="chat">
          {thread.map((turn, i) => {
            const isOpen = turn.proposal && turn.status === "pending";
            const p = turn.proposal;
            const applicable = p?.actions.some((a) => a.type !== "clarify");
            return (
              <div key={i} className="chat-turn">
                <p className="bubble me">{turn.transcript}</p>
                {p && (
                  <div className={`proposal ${turn.status !== "pending" ? "faded" : ""}`}>
                    <p className="summary">{p.summary}</p>
                    <ul>
                      {p.actions.map((a, j) => (
                        <li key={j}>
                          {a.type === "clarify" ? <b>❓ {a.question}</b> : describeAction(a)}
                          {p.issues
                            .filter((issue) => issue.index === j)
                            .map((issue) => (
                              <span key={issue.problem} className="issue">
                                {issue.problem}
                              </span>
                            ))}
                          {isOpen && a.type === "clarify" && a.options.length > 0 && (
                            <span className="options">
                              {a.options.map((o) => (
                                <button key={o} className="option" disabled={busy} onClick={() => void send(o)}>
                                  {o}
                                </button>
                              ))}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {p.stats && <p className="stats">{describeStats(p.stats)}</p>}
                    {isOpen ? (
                      <div className="row">
                        {applicable && (
                          <button disabled={busy || p.issues.length > 0} onClick={() => void resolve("confirm")}>
                            确认
                          </button>
                        )}
                        <button className="secondary" disabled={busy} onClick={() => void resolve("reject")}>
                          取消
                        </button>
                        <span className="hint">不对？直接在下面告诉 AI 怎么改</span>
                      </div>
                    ) : (
                      <p className="state">
                        {turn.status === "superseded" && "已被下一轮回答替代"}
                        {turn.status === "confirmed" && "✓ 已保存"}
                        {turn.status === "rejected" && "已取消"}
                      </p>
                    )}
                  </div>
                )}
                {turn.error && <p className="error">{turn.error}</p>}
              </div>
            );
          })}
        </div>
      )}

      {live && <AiConsole live={live} />}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(text);
            }
          }}
          placeholder={
            open ? "回复 AI：例如「不对，是二楼」或回答它的问题" : "例如：帮我给小张明天安排 151 coast rd 拉线的活"
          }
        />
        <button type="submit" disabled={busy || !text.trim()}>
          {busy ? "AI 处理中…" : open ? "回复" : "发送"}
        </button>
      </form>
    </section>
  );
}
