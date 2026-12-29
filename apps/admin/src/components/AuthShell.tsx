"use client";

import { Building2, ChartNoAxesColumn, CalendarDays, ChevronDown, ChevronRight, LayoutGrid, LogOut, Package, PanelLeft, Sparkles, Users, X, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, ROLE_LABELS, type Me } from "@sparkytalk/shared";
import { api, getToken, setToken } from "@/lib/api";
import { notifyDataChanged } from "@/lib/events";
import { useSlidingPill } from "@/lib/motion";
import { CommandBox } from "./CommandBox";
import { OverviewProvider, useOverview } from "./Overview";

type State = { status: "loading" } | { status: "signedOut" } | { status: "signedIn"; me: Me };

const MeContext = createContext<Me | null>(null);

/** The signed-in user; only for components inside AuthShell. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside AuthShell");
  return me;
}

const NAV = [
  { href: "/", label: "今天", Icon: LayoutGrid },
  { href: "/schedule", label: "排班", Icon: CalendarDays },
  { href: "/sites", label: "工地", Icon: Building2 },
  { href: "/employees", label: "员工", Icon: Users },
  { href: "/inventory", label: "库存", Icon: Package },
  { href: "/reports", label: "总结", Icon: ChartNoAxesColumn },
];

const AiPanelContext = createContext<() => void>(() => undefined);

/** Opens the AI assistant panel. */
export const useAiPanel = () => useContext(AiPanelContext);

/** Shows the login form until the user signs in, then the navigation and the page. */
export function AuthShell({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    if (!getToken()) {
      setState({ status: "signedOut" });
      return;
    }
    api
      .me()
      .then((me) => setState({ status: "signedIn", me }))
      .catch(() => setState({ status: "signedOut" }));
  }, []);

  if (state.status === "loading") return null;
  if (state.status === "signedOut") {
    return <LoginForm onSignedIn={(me) => setState({ status: "signedIn", me })} />;
  }

  const { me } = state;
  const logout = async () => {
    await api.logout().catch(() => undefined);
    setToken(null);
    setState({ status: "signedOut" });
  };

  return (
    <MeContext value={me}>
      {me.role === "worker" ? (
        <main className="login">
          <div className="card">
            <p>后台只给老板和办公室使用，工人请用手机 App。</p>
            <button className="secondary" onClick={() => void logout()}>
              退出登录
            </button>
          </div>
        </main>
      ) : (
        <OverviewProvider>
          <Shell me={me} onLogout={() => void logout()}>
            {children}
          </Shell>
        </OverviewProvider>
      )}
    </MeContext>
  );
}

function Shell({ me, onLogout, children }: { me: Me; onLogout: () => void; children: ReactNode }) {
  const pathname = usePathname();
  const overview = useOverview();
  const navRef = useSlidingPill<HTMLElement>();
  const [aiOpen, setAiOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const openAi = useCallback(() => setAiOpen(true), []);
  const counts: Record<string, number | undefined> = {
    "/sites": overview?.sites.filter((s) => !s.archived).length,
    "/employees": overview?.staff.filter((p) => p.active).length,
  };
  const attention = overview?.attention.length ?? 0;

  return (
    <AiPanelContext value={openAi}>
      <div className={`app ${aiOpen ? "with-ai" : ""} ${narrow ? "narrow" : ""}`}>
        <aside className="sidebar">
          <header>
            <Logo />
            <button
              className="round"
              aria-label={narrow ? "展开侧栏" : "收起侧栏"}
              aria-expanded={!narrow}
              onClick={() => setNarrow(!narrow)}
            >
              <PanelLeft size={17} aria-hidden />
            </button>
          </header>
          <details className="account">
            <summary>
              <i aria-hidden>
                <Zap size={18} />
              </i>
              <span>
                {me.companyName}
                <small>
                  {me.name}，{ROLE_LABELS[me.role].zh}
                </small>
              </span>
              <ChevronDown size={16} aria-hidden />
            </summary>
            <button className="text" onClick={onLogout}>
              <LogOut size={16} aria-hidden /> 退出登录
            </button>
          </details>
          <nav className="pill-track" ref={navRef} aria-label="主导航">
            {NAV.map(({ href, label, Icon }) => {
              const current = href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <Link key={href} href={href} aria-label={label} title={label} aria-current={current ? "page" : undefined}>
                  <Icon size={19} aria-hidden />
                  <span>{label}</span>
                  {counts[href] !== undefined && <b className="mono">{counts[href]}</b>}
                </Link>
              );
            })}
          </nav>
          <div className="ai-card">
            <div>
              <i aria-hidden>
                <Sparkles size={18} />
              </i>
              <span>
                AI 助手
                <small>一句话排工</small>
              </span>
              <button role="switch" aria-checked={aiOpen} aria-label="打开 AI 助手" onClick={() => setAiOpen(!aiOpen)} />
            </div>
            <Link href="/">
              {attention ? `今天 ${attention} 件事要处理` : "今天没有要处理的事"} <ChevronRight size={16} aria-hidden />
            </Link>
          </div>
        </aside>
        {/* Keyed so each page starts scrolled to the top. */}
        <main key={pathname}>{children}</main>
        {/* Hidden rather than removed, so closing the panel keeps the conversation. */}
        <aside className="ai-panel" hidden={!aiOpen} aria-label="AI 助手">
          <header className="panel-head">
            <h2>AI 助手</h2>
            <button type="button" className="round" aria-label="关闭 AI 助手" onClick={() => setAiOpen(false)}>
              <X size={18} aria-hidden />
            </button>
          </header>
          <CommandBox onApplied={notifyDataChanged} />
        </aside>
      </div>
    </AiPanelContext>
  );
}

function Logo() {
  return (
    <span className="logo">
      <i aria-hidden>
        <b />
        <b />
        <b />
        <b />
      </i>
      SparkyTalk
    </span>
  );
}

function LoginForm({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.login(username, password);
      setToken(token);
      onSignedIn(await api.me());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError("用户名或密码不对");
      else if (err instanceof ApiError && err.status === 429) setError("尝试次数太多，请 15 分钟后再试");
      else setError("连不上服务器，请稍后再试");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form onSubmit={(e) => void submit(e)}>
        <Logo />
        <h1>登录后台</h1>
        <label>
          用户名
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
          />
        </label>
        <label>
          密码
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy || !username || !password}>
          {busy ? "登录中…" : "登录"}
        </button>
      </form>
    </main>
  );
}
