"use client";

import { useCallback, useEffect, useState } from "react";
import { Stage, type Site, type SiteProgress } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { useDataChanged } from "@/lib/events";

/** Room blocks per level, whiter with each finished stage. A diagram, not the real layout. */
export function FloorPlan({ site }: { site: Site }) {
  const [progress, setProgress] = useState<SiteProgress | null>(null);
  const load = useCallback(() => {
    api
      .siteProgress(site.id)
      .then(setProgress)
      .catch(() => undefined); // the drawing still works without progress
  }, [site.id]);
  useEffect(load, [load]);
  useDataChanged(load);

  const levels = site.levels.filter((l) => l.rooms.length);
  if (!levels.length) return <p className="plan-empty">还没有房间</p>;
  return (
    <div className="floor" role="img" aria-label={`${site.displayName} 房间进度示意图`}>
      {levels.map((level) => (
        <div key={level.id} className="floor-level">
          {level.rooms.map((room) => {
            const cells = progress?.rooms.filter((r) => r.roomId === room.id) ?? [];
            const done = cells.filter((r) => r.status === "done").length;
            return (
              <span
                key={room.id}
                className={done === Stage.options.length ? "finished" : ""}
                style={{ "--done": `${(done / Stage.options.length) * 100}%` } as React.CSSProperties}
              >
                {cells.some((r) => r.status === "in_progress") && <i aria-hidden />}
                {room.name}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
