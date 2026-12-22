"use client";

import { useState } from "react";
import { splitNames } from "@/lib/format";

export interface DraftLevel {
  id?: string;
  name: string;
  rooms: { id?: string; name: string }[];
}

/** Drops blank rows, ready to send. */
export function cleanLevels(levels: DraftLevel[]): DraftLevel[] {
  return levels
    .map((l) => ({
      ...l,
      name: l.name.trim(),
      rooms: l.rooms.map((r) => ({ ...r, name: r.name.trim() })).filter((r) => r.name),
    }))
    .filter((l) => l.name || l.rooms.length)
    .map((l, i) => ({ ...l, name: l.name || `楼层 ${i + 1}` }));
}

/** Edit a site's levels and rooms. */
export function StructureEditor({
  value,
  onChange,
}: {
  value: DraftLevel[];
  onChange: (levels: DraftLevel[]) => void;
}) {
  const setLevel = (i: number, level: DraftLevel) => onChange(value.map((l, j) => (j === i ? level : l)));
  return (
    <div className="structure">
      {value.map((level, i) => (
        <fieldset key={level.id ?? `new-${i}`}>
          <div className="level-head">
            <input
              aria-label="楼层名称"
              placeholder="楼层名称，如 一楼"
              value={level.name}
              onChange={(e) => setLevel(i, { ...level, name: e.target.value })}
            />
            <button
              type="button"
              className="link"
              aria-label={`删除楼层 ${level.name}`}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              删除楼层
            </button>
          </div>
          <div className="items">
            {level.rooms.map((room, r) => (
              <span key={room.id ?? `new-${r}`} className="item">
                <input
                  aria-label="房间名称"
                  value={room.name}
                  size={Math.max(6, room.name.length + 2)}
                  onChange={(e) =>
                    setLevel(i, {
                      ...level,
                      rooms: level.rooms.map((x, j) => (j === r ? { ...x, name: e.target.value } : x)),
                    })
                  }
                />
                <button
                  type="button"
                  className="link"
                  aria-label={`删除房间 ${room.name}`}
                  onClick={() => setLevel(i, { ...level, rooms: level.rooms.filter((_, j) => j !== r) })}
                >
                  ×
                </button>
              </span>
            ))}
            <AddRooms
              onAdd={(names) => setLevel(i, { ...level, rooms: [...level.rooms, ...names.map((name) => ({ name }))] })}
            />
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => onChange([...value, { name: "", rooms: [] }])}
      >
        + 加一层
      </button>
    </div>
  );
}

function AddRooms({ onAdd }: { onAdd: (names: string[]) => void }) {
  const [text, setText] = useState("");
  const add = () => {
    const names = splitNames(text);
    if (names.length) onAdd(names);
    setText("");
  };
  return (
    <span className="item add">
      <input
        className="wide"
        aria-label="加房间"
        placeholder="加房间，可用逗号隔开多个"
        value={text}
        onChange={(e) => setText(e.target.value)}
        // Also on blur, so rooms typed just before pressing 保存 aren't lost.
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            add();
          }
        }}
      />
    </span>
  );
}
