"use client";

import { useEffect, useState } from "react";
import {
  COMMAND_STEPS,
  describeAction,
  describeProgress,
  progressStep,
  type CommandProgress,
  type CommandProposal,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";

/** Steps with a tick for each one done, what the AI is doing now, and the seconds so far. */
function WaitProgress({ progress }: { progress: CommandProgress | null }) {
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  const step = progressStep(progress);
  return (
    <div className="wait" role="status" aria-live="polite">
      <ol>
        {COMMAND_STEPS.map((s, i) => (
          <li key={s.stage} className={i < step ? "done" : i === step ? "active" : ""}>
            {i < step ? "✓" : i === step ? <span className="spinner" aria-hidden /> : "○"} {s.label}
          </li>
        ))}
      </ol>
      <p className="now">
        <span>{progress ? describeProgress(progress) : "正在发送…"}</span>
        <span className="elapsed">{((now - started) / 1000).toFixed(1)} 秒</span>
      </p>
    </div>
  );
}

/**
 * Type (or later, speak) an instruction → AI proposal → confirm.
 * Nothing is saved until the user presses 确认.
 */
export function CommandBox({ onApplied }: { onApplied?: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<CommandProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [progress, setProgress] = useState<CommandProgress | null>(null);

  async function run<T>(fn: () => Promise<T>) {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>一句话安排</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          setProposal(null);
          setProgress(null);
          setWaiting(true);
          void run(async () => {
            try {
              setProposal(await api.commandWithProgress(text.trim(), setProgress));
            } finally {
              setWaiting(false);
            }
          });
        }}
      >
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="例如：帮我给小张明天安排 151 coast rd 拉线的活"
        />
        <button type="submit" disabled={busy || !text.trim()}>
          {waiting ? "解析中…" : "解析"}
        </button>
      </form>

      {waiting && <WaitProgress progress={progress} />}

      {proposal && (
        <div className="proposal">
          <p className="summary">{proposal.summary}</p>
          <ul>
            {proposal.actions.map((a, i) => (
              <li key={i}>
                {describeAction(a)}
                {proposal.issues
                  .filter((issue) => issue.index === i)
                  .map((issue) => (
                    <span key={issue.problem} className="issue">
                      {issue.problem}
                    </span>
                  ))}
              </li>
            ))}
          </ul>
          <div className="row">
            <button
              disabled={busy || proposal.issues.length > 0}
              onClick={() =>
                void run(async () => {
                  await api.confirmCommand(proposal.proposalId);
                  setProposal(null);
                  setText("");
                  onApplied?.();
                })
              }
            >
              确认
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api.reject(proposal.proposalId);
                  setProposal(null);
                })
              }
            >
              取消
            </button>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
