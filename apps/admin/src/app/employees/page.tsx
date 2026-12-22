"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ROLE_LABELS, Role, type EmployeeRow } from "@sparkytalk/shared";
import { useMe } from "@/components/AuthShell";
import { Modal } from "@/components/Modal";
import { Avatar, Badge, PageHead } from "@/components/ui";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { errorText } from "@/lib/errors";
import { notifyDataChanged, useDataChanged } from "@/lib/events";
import { splitNames } from "@/lib/format";

export default function EmployeesPage() {
  const me = useMe();
  const [staff, setStaff] = useState<EmployeeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showLeft, setShowLeft] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | "new" | null>(null);
  const [login, setLogin] = useState<EmployeeRow | null>(null);

  const load = useCallback(() => {
    api
      .employees()
      .then((rows) => {
        setStaff(rows);
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, []);
  useEffect(load, [load]);
  useDataChanged(load);

  const done = () => {
    setEditing(null);
    setLogin(null);
    notifyDataChanged();
  };

  async function setActive(p: EmployeeRow, active: boolean) {
    if (!active && !(await askConfirm(`停用 ${p.name}？停用后立刻退出登录，也不能再被安排工作。历史记录会保留。`))) return;
    try {
      await api.updateEmployee(p.id, { active });
      notifyDataChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const shown = staff?.filter((p) => p.active || showLeft) ?? [];
  const leftCount = staff?.filter((p) => !p.active).length ?? 0;

  return (
    <>
      <PageHead title="员工" meta={staff && `${staff.length - leftCount} 人在职`}>
        <button onClick={() => setEditing("new")}>
          <Plus size={16} /> 新增员工
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      <section className="card flush scroll-x">
        <table className="list">
          <thead>
            <tr>
              <th>姓名</th>
              <th>角色</th>
              <th>电话</th>
              <th>登录</th>
              <th><span className="sr-only">操作</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const canEdit = p.role !== "owner" || me.role === "owner";
              return (
                <tr key={p.id} className={p.active ? undefined : "inactive"}>
                  <td>
                    <span className="person-cell">
                      <Avatar name={p.name} />
                      <span>
                        <b>{p.name}</b>
                        {p.id === me.id && "（我）"}
                        <small>{p.aliases.join("、")}</small>
                      </span>
                    </span>
                  </td>
                  <td><Badge tone={p.role === "worker" ? "neutral" : "info"}>{ROLE_LABELS[p.role].zh}</Badge></td>
                  <td>{p.phone ? <a href={`tel:${p.phone}`}>{p.phone}</a> : <span className="muted">—</span>}</td>
                  <td>{!p.active ? <Badge>已停用</Badge> : (p.username ?? <span className="muted">未开通</span>)}</td>
                  <td className="cell-actions">
                    {canEdit && p.active && (
                      <>
                        <button className="text" onClick={() => setEditing(p)}>
                          编辑
                        </button>
                        <button className="text" onClick={() => setLogin(p)}>
                          {p.username ? "改密码" : "开通登录"}
                        </button>
                      </>
                    )}
                    {canEdit && p.id !== me.id && (
                      <button className="text" onClick={() => void setActive(p, !p.active)}>
                        {p.active ? "停用" : "恢复"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {leftCount > 0 && (
          <label className="check table-foot">
            <input type="checkbox" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} />
            显示已停用（{leftCount}）
          </label>
        )}
      </section>
      {editing && (
        <EmployeeForm employee={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={done} />
      )}
      {login && <LoginDetails employee={login} onClose={() => setLogin(null)} onSaved={done} />}
    </>
  );
}

function EmployeeForm({
  employee,
  onClose,
  onSaved,
}: {
  employee?: EmployeeRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const me = useMe();
  const [name, setName] = useState(employee?.name ?? "");
  const [aliases, setAliases] = useState(employee?.aliases.join("、") ?? "");
  const [role, setRole] = useState<Role>(employee?.role ?? "worker");
  const [phone, setPhone] = useState(employee?.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMe = employee?.id === me.id;

  async function save() {
    setBusy(true);
    setError(null);
    const input = { name: name.trim(), aliases: splitNames(aliases), phone: phone.trim() || null };
    try {
      if (employee) await api.updateEmployee(employee.id, isMe ? input : { ...input, role });
      else await api.createEmployee({ ...input, role });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={employee ? "编辑员工" : "新增员工"} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label>
          姓名
          <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          别名（说话时怎么叫，AI 靠它认人，用逗号隔开）
          <input value={aliases} placeholder="小张、David" onChange={(e) => setAliases(e.target.value)} />
        </label>
        <label>
          角色
          <select value={role} disabled={isMe} onChange={(e) => setRole(e.target.value as Role)}>
            {Role.options
              .filter((r) => r !== "owner" || me.role === "owner")
              .map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r].zh}
                </option>
              ))}
          </select>
        </label>
        <label>
          电话
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || !name.trim()}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LoginDetails({
  employee,
  onClose,
  onSaved,
}: {
  employee: EmployeeRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [username, setUsername] = useState(employee.username ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.setEmployeeLogin(employee.id, { username, password });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={`${employee.name} 的登录`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label>
          用户名（3–30 位字母、数字或 . _ -）
          <input
            required
            pattern="[A-Za-z0-9._\-]{3,30}"
            autoComplete="off"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label>
          新密码（至少 8 位）
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <p className="muted small">保存后，这个账号在其他设备上会退出登录。</p>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}
