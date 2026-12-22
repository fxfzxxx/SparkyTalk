"use client";

import { useState } from "react";
import type { BlueprintProposal } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { StructureEditor, cleanLevels, type DraftLevel } from "./StructureEditor";

/** Drop a plan PDF → AI extraction → owner reviews/edits → site created. */
export function BlueprintUpload({ onCreated }: { onCreated: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<BlueprintProposal | null>(null);
  const [form, setForm] = useState({ displayName: "", address: "", legal: "", area: "" });
  const [levels, setLevels] = useState<DraftLevel[]>([]);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const p = await api.uploadBlueprint(file, file.name);
      setProposal(p);
      setForm({
        displayName: p.address ?? p.legalDescription ?? file.name.replace(/\.pdf$/i, ""),
        address: p.address ?? "",
        legal: p.legalDescription ?? "",
        area: p.floorAreaM2?.toString() ?? "",
      });
      setLevels(p.levels.map((l) => ({ name: l.name, rooms: l.rooms.map((name) => ({ name })) })));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!proposal) return;
    setBusy(true);
    setError(null);
    try {
      const area = Number(form.area);
      await api.confirmBlueprint(proposal.proposalId, {
        displayName: form.displayName.trim(),
        officialAddress: form.address.trim() || null,
        legalDescription: form.legal.trim() || null,
        aliases: [],
        floorAreaM2: form.area.trim() && Number.isFinite(area) ? area : null,
        levels: cleanLevels(levels).map((l) => ({ name: l.name, rooms: l.rooms.map((r) => r.name) })),
      });
      setProposal(null);
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof typeof form, label: string) => (
    <label>
      {label}
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <section className="card">
      <h2>拖入蓝图建工地</h2>
      {!proposal && (
        <label
          className="dropzone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files[0];
            if (file) void upload(file);
          }}
        >
          {busy ? "AI 正在读图纸…" : "把 PDF 图纸拖到这里，或点击选择文件"}
          <input
            type="file"
            accept="application/pdf"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
        </label>
      )}
      {proposal && (
        <div className="form">
          <p className="muted">
            请核对 AI 识别结果（地址可信度 {proposal.confidence.address}，面积 {proposal.confidence.floorArea}，房间{" "}
            {proposal.confidence.rooms}）。{proposal.notes}
          </p>
          {field("displayName", "工地名称")}
          {field("address", "正式地址（新分区可留空）")}
          {field("legal", "Lot / DP")}
          {field("area", "面积 m²（仅图纸上写明的）")}
          <div>
            <span className="label">楼层与房间</span>
            <StructureEditor value={levels} onChange={setLevels} />
          </div>
          <div className="row">
            <button disabled={busy || !form.displayName.trim()} onClick={() => void confirm()}>
              确认建工地
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                void api.reject(proposal.proposalId).catch(() => undefined);
                setProposal(null);
              }}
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
