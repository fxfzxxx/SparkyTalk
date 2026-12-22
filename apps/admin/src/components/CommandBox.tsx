"use client";

import { LoaderCircle, SendHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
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
import { errorText } from "@/lib/errors";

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

/** What the AI is doing right now; the technical details are one click away. */
function AiProgress({ live }: { live: CommandLive }) {
  const elapsed = useElapsed();
  const step = progressStep(live.progress);
  return (
    <div className="ai-progress" role="status" aria-live="polite" aria-label="AI 正在处理">
      <p>
        <LoaderCircle size={16} className="spin" aria-hidden />
        {live.progress ? describeProgress(live.progress) : "正在发送…"}
        <span className="muted">{elapsed.toFixed(0)} 秒</span>
      </p>
      <ol>
        {COMMAND_STEPS.map((s, i) => (
          <li key={s.stage} className={i < step ? "done" : i === step ? "active" : ""}>
            {s.label}
          </li>
        ))}
      </ol>
      {live.traces.length > 0 && (
        <ul>
          {live.traces.map((t, i) => (
            <li key={i}>
              {TRACE_LABEL[t.kind]}「{t.spoken}」
              {t.matched ? <b>{t.matched}</b> : <span className="warn-text">没认出来，待确认</span>}
            </li>
          ))}
        </ul>
      )}
      {(live.meta || live.thinking) && (
        <details>
          <summary>处理详情</summary>
          {live.meta && (
            <p>
              {live.meta.model}，{live.meta.employees} 名员工，{live.meta.sites} 个工地，{live.meta.rooms} 个房间
            </p>
          )}
          <p className="ai-thinking">{live.thinking || "等待推理摘要…"}</p>
        </details>
      )}
    </div>
  );
}

const EXAMPLES = ["明天安排小张去 151 Coast Rd 拉线", "小张下午别去 151 了，去 22 Smith St 接个急活", "151 一楼拉线完成了，二楼还要半天"];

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
      const error = errorText(err);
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
      const error = errorText(err);
      setThread((t) => t.map((turn) => (turn.proposal === open ? { ...turn, error } : turn)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="assistant">
      {thread.length === 0 && !live && (
        <div className="ai-intro">
          <p>用一句话安排工作、改计划或汇报进度。确认之前不会保存任何内容。</p>
          {EXAMPLES.map((e) => (
            <button key={e} className="secondary" onClick={() => setText(e)}>
              {e}
            </button>
          ))}
        </div>
      )}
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
                          {a.type === "clarify" ? <b>{a.question}</b> : describeAction(a)}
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
                    {p.stats && (
                      <details className="ai-stats">
                        <summary>处理详情</summary>
                        {describeStats(p.stats)}
                      </details>
                    )}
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
                        {turn.status === "confirmed" && "已保存"}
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

      {live && <AiProgress live={live} />}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <textarea
          aria-label="对 AI 说"
          rows={3}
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
          <SendHorizontal size={16} aria-hidden /> {busy ? "处理中" : open ? "回复" : "发送"}
        </button>
      </form>
    </section>
  );
}
