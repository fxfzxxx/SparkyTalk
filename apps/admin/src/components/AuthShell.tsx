"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, type Me } from "@sparkytalk/shared";
import { api, getToken, setToken } from "@/lib/api";

type State = { status: "loading" } | { status: "signedOut" } | { status: "signedIn"; me: Me };

const MeContext = createContext<Me | null>(null);

/** The signed-in user; only for components inside AuthShell. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside AuthShell");
  return me;
}

const NAV = [
  { href: "/", label: "今天" },
  { href: "/schedule", label: "排班" },
  { href: "/sites", label: "工地" },
  { href: "/employees", label: "员工" },
];

/** Shows the login form until the user signs in, then the top bar and the page. */
export function AuthShell({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const pathname = usePathname();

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
      <header className="topbar">
        <strong>SparkyTalk</strong>
        <nav>
          {me.role !== "worker" &&
            NAV.map(({ href, label }) => {
              const current = href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <Link key={href} href={href} aria-current={current ? "page" : undefined}>
                  {label}
                </Link>
              );
            })}
        </nav>
        <span className="user-menu">
          {me.name}
          <button type="button" className="secondary" onClick={() => void logout()}>
            退出
          </button>
        </span>
      </header>
      <main>
        {me.role === "worker" ? (
          <p className="card">后台只给老板和办公室使用，工人请用手机 App。</p>
        ) : (
          children
        )}
      </main>
    </MeContext>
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
      <form className="card" onSubmit={(e) => void submit(e)}>
        <h1>SparkyTalk</h1>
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
