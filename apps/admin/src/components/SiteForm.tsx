"use client";

import { useState } from "react";
import type { Site } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { errorText } from "@/lib/errors";
import { splitNames } from "@/lib/format";
import { Modal } from "./Modal";
import { StructureEditor, cleanLevels, type DraftLevel } from "./StructureEditor";

/** Create a site by hand, or edit an existing one. */
export function SiteForm({
  site,
  onClose,
  onSaved,
}: {
  site?: Site;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [form, setForm] = useState({
    displayName: site?.displayName ?? "",
    officialAddress: site?.officialAddress ?? "",
    legalDescription: site?.legalDescription ?? "",
    aliases: site?.aliases.join("、") ?? "",
    area: site?.floorAreaM2?.toString() ?? "",
  });
  const [levels, setLevels] = useState<DraftLevel[]>(
    site?.levels.map((l) => ({ id: l.id, name: l.name, rooms: l.rooms.map((r) => ({ id: r.id, name: r.name })) })) ?? [
      { name: "一楼", rooms: [] },
    ],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const field = (key: keyof typeof form, label: string, props: React.ComponentProps<"input"> = {}) => (
    <label>
      {label}
      <input {...props} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  async function save() {
    const next = cleanLevels(levels);
    if (site) {
      const kept = new Set(next.flatMap((l) => l.rooms.map((r) => r.id)));
      const gone = site.levels.flatMap((l) => l.rooms).filter((r) => !kept.has(r.id));
      if (
        gone.length &&
        !(await askConfirm(`会删除 ${gone.length} 个房间（${gone.map((r) => r.name).join("、")}）和它们的进度记录，确定吗？`))
      ) {
        return;
      }
    }
    const input = {
      displayName: form.displayName.trim(),
      officialAddress: form.officialAddress.trim() || null,
      legalDescription: form.legalDescription.trim() || null,
      aliases: splitNames(form.aliases),
      floorAreaM2: form.area ? Number(form.area) : null,
    };
    setBusy(true);
    setError(null);
    try {
      if (site) {
        await api.updateSite(site.id, { ...input, levels: next });
        onSaved(site.id);
      } else {
        const { id } = await api.createSite({
          ...input,
          levels: next.map((l) => ({ name: l.name, rooms: l.rooms.map((r) => r.name) })),
        });
        onSaved(id);
      }
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={site ? "编辑工地" : "新建工地"} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {field("displayName", "工地名称", { required: true, placeholder: "如 151 Coast Rd，或 老王那个新房" })}
        {field("officialAddress", "正式地址（新分区可留空）")}
        {field("legalDescription", "Lot / DP")}
        {field("aliases", "别名（说话时会用到的叫法，用逗号隔开）", { placeholder: "老王家、Smith 那个" })}
        {field("area", "面积 m²", { type: "number", min: 1, step: "any" })}
        <div>
          <span className="label">楼层与房间</span>
          <StructureEditor value={levels} onChange={setLevels} />
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || !form.displayName.trim()}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}
