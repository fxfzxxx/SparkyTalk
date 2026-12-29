"use client";

import { useCallback, useEffect, useState } from "react";
import { MATERIAL_UNITS, errorText, type Material } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { UnitSelect } from "./MaterialForm";
import { Modal } from "./Modal";

/** The company's list of materials, which people pick from when recording. */
export function MaterialList({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<Material[]>([]);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState(MATERIAL_UNITS[0]!);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .materials()
      .then(setList)
      .catch((err) => setError(errorText(err)));
  }, []);
  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      load();
    }
  }

  return (
    <Modal title="材料清单" onClose={onClose}>
      <div className="form">
        <p className="muted">记材料时从这里选。停用后不再出现，以前的记录还在。</p>
        <form
          className="add-row"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.createMaterial({ name: name.trim(), unit })).then((ok) => ok && setName(""));
          }}
        >
          <input aria-label="新材料" value={name} maxLength={100} placeholder="新材料，如 感应灯" onChange={(e) => setName(e.target.value)} />
          <UnitSelect value={unit} onChange={setUnit} />
          <button type="submit" disabled={!name.trim()}>
            添加
          </button>
        </form>
        {error && <p className="error">{error}</p>}
        <ul className="amounts editable">
          {list.map((m) => (
            <li key={`${m.id} ${m.name}`} className={m.active ? undefined : "muted"}>
              <input
                aria-label={`${m.name} 的名称`}
                defaultValue={m.name}
                maxLength={100}
                disabled={!m.active}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (!next) e.target.value = m.name;
                  else if (next !== m.name) {
                    const field = e.target;
                    void run(() => api.updateMaterial(m.id, { name: next })).then((ok) => {
                      if (!ok) field.value = m.name;
                    });
                  }
                }}
              />
              <span className="muted">{m.unit}</span>
              <button className="text" onClick={() => void run(() => api.updateMaterial(m.id, { active: !m.active }))}>
                {m.active ? "停用" : "恢复"}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
