"use client";

import { Building2, CalendarDays, LayoutDashboard, LogOut, Sparkles, Users, X, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, type Me } from "@sparkytalk/shared";
import { api, getToken, setToken } from "@/lib/api";

import { notifyDataChanged } from "@/lib/events";
import { CommandBox } from "./CommandBox";
import { GlobalSearch } from "./GlobalSearch";
import { Avatar } from "./ui";

type State = { status: "loading" } | { status: "signedOut" } | { status: "signedIn"; me: Me };

const MeContext = createContext<Me | null>(null);

/** The signed-in user; only for components inside AuthShell. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside AuthShell");
  return me;
}

const NAV = [
  { href: "/", label: "今天", Icon: LayoutDashboard },
  { href: "/schedule", label: "排班", Icon: CalendarDays },
  { href: "/sites", label: "工地", Icon: Building2 },
  { href: "/employees", label: "员工", Icon: Users },
];

/** Shows the login form until the user signs in, then the navigation and the page. */
export function AuthShell({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const pathname = usePathname();
  const [aiOpen, setAiOpen] = useState(false);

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
      <div className={`app ${aiOpen ? "with-ai" : ""}`}>
        <aside className="sidebar">
          <Logo />
          <nav aria-label="主导航">
            {me.role !== "worker" &&
              NAV.map(({ href, label, Icon }) => {
                const current = href === "/" ? pathname === "/" : pathname.startsWith(href);
                return (
                  <Link key={href} href={href} aria-current={current ? "page" : undefined}>
                    <Icon size={18} aria-hidden />
                    {label}
                  </Link>
                );
              })}
          </nav>
        </aside>
        <header className="topbar">
          {me.role !== "worker" && (
            <>
              <GlobalSearch />
              <button className="secondary ai-toggle" aria-expanded={aiOpen} onClick={() => setAiOpen(!aiOpen)}>
                <Sparkles size={16} aria-hidden /> AI 助手
              </button>
            </>
          )}
          <span className="user-menu">
            <Avatar name={me.name} />
            <span className="user-name">{me.name}</span>
            <button type="button" className="icon logout" aria-label="退出登录" title="退出登录" onClick={() => void logout()}>
              <LogOut size={16} />
            </button>
          </span>
        </header>
        {/* Keyed so each page starts scrolled to the top. */}
        <main key={pathname}>
          {me.role === "worker" ? (
            <p className="card">后台只给老板和办公室使用，工人请用手机 App。</p>
          ) : (
            children
          )}
        </main>
        {me.role !== "worker" && (
          // Hidden rather than removed, so closing the panel keeps the conversation.
          <aside className="ai-panel" hidden={!aiOpen} aria-label="AI 助手">
            <header className="panel-head">
              <h2>AI 助手</h2>
              <button type="button" className="icon" aria-label="关闭 AI 助手" onClick={() => setAiOpen(false)}>
                <X size={18} />
              </button>
            </header>
            <CommandBox onApplied={notifyDataChanged} />
          </aside>
        )}
      </div>
    </MeContext>
  );
}

function Logo() {
  return (
    <span className="logo">
      <i aria-hidden>
        <Zap size={16} fill="currentColor" />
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
      const { token, user } = await api.login(username, password);
      setToken(token);
      onSignedIn(user);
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
