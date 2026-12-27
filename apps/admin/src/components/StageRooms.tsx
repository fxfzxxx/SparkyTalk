"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { STAGE_LABELS, Stage, type Site, type SiteProgress } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { useDataChanged } from "@/lib/events";

/**
 * The stage the site is on (the first one not finished everywhere) and which rooms still need it.
 * A room is only a few lights and sockets, so it is done or not: no progress per room.
 */
export function StageRooms({ site }: { site: Site }) {
  const [progress, setProgress] = useState<SiteProgress | null>(null);
  const load = useCallback(() => {
    api
      .siteProgress(site.id)
      .then(setProgress)
      .catch(() => undefined); // the open page reports connection problems
  }, [site.id]);
  useEffect(load, [load]);
  useDataChanged(load);

  const levels = site.levels.filter((l) => l.rooms.length);
  const rooms = levels.flatMap((l) => l.rooms);
  const statusOf = (roomId: string, stage: Stage) =>
    progress?.rooms.find((r) => r.roomId === roomId && r.stage === stage)?.status ?? "not_started";
  const doneIn = (stage: Stage) => rooms.filter((r) => statusOf(r.id, stage) === "done").length;
  const stage = Stage.options.find((s) => doneIn(s) < rooms.length);

  if (!rooms.length) return <p className="stage-rooms muted">还没有房间</p>;
  if (!progress) return <div className="stage-rooms" />;
  return (
    <div className="stage-rooms">
      <header>
        <b>{stage ? STAGE_LABELS[stage].zh : "房间全部完工"}</b>
        <span>
          {stage ? `做完 ${doneIn(stage)}/${rooms.length} 间` : `${rooms.length} 间`}
        </span>
      </header>
      {levels.map((level) => (
        <div key={level.id}>
          {levels.length > 1 && <small>{level.name}</small>}
          <ul>
            {level.rooms.map((room) => {
              const status = stage ? statusOf(room.id, stage) : "done";
              return (
                <li key={room.id} className={status}>
                  {status === "done" && <Check size={13} aria-hidden />}
                  {status === "in_progress" && <i aria-hidden />}
                  {room.name}
                  <span className="sr-only">
                    {status === "done" ? "做完了" : status === "in_progress" ? "正在做" : "还没做"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
