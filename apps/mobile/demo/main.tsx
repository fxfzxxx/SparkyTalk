import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { setDemo } from '../../admin/demo/mock-api';
import TodayScreen from '../src/app/(tabs)/index';
import MeScreen from '../src/app/(tabs)/me';
import SitesScreen from '../src/app/(tabs)/sites';
import TalkScreen from '../src/app/(tabs)/talk';
import LoginScreen from '../src/app/login';
import CountScreen from '../src/app/count/[id]';
import MaterialScreen from '../src/app/stock/[id]';
import SiteScreen from '../src/app/site/[id]';
import { TabBar } from '../src/components/tab-bar';
import { api } from '../src/lib/api';
import { outbox } from '../src/lib/data';
import { setSession, useSession } from '../src/lib/session';
import { router, usePath } from './router';

const SCREENS = { index: TodayScreen, sites: SitesScreen, talk: TalkScreen, me: MeScreen };
const PEOPLE = [
  { id: 'zhang', label: '工人' },
  { id: 'aaron', label: '老板' },
];

async function signInAs(user: string) {
  setDemo({ user });
  router.reset('/');
  await setSession({ token: 'demo', user: await api.me() });
}

function Phone() {
  const path = usePath();
  if (!useSession()) return <LoginScreen />;
  if (path.startsWith('/stock/')) return <MaterialScreen key={path} />;
  if (path.startsWith('/count/')) return <CountScreen key={path} />;
  if (path.startsWith('/site/')) return <SiteScreen key={path} />;
  const tab = (path.slice(1) || 'index') as keyof typeof SCREENS;
  const Tab = SCREENS[tab];
  return (
    <>
      <Tab key={tab} />
      <TabBar current={tab} onSelect={(name) => router.reset(name === 'index' ? '/' : `/${name}`)} />
    </>
  );
}

function Demo() {
  const user = useSession()?.user.id;
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    setDemo({ offline });
    if (!offline) void outbox.flush();
  }, [offline]);
  return (
    <>
      <header>
        <div role="group" aria-label="用谁的手机看">
          {PEOPLE.map((p) => (
            <button key={p.id} aria-pressed={user === p.id} disabled={offline} onClick={() => void signInAs(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <button className="signal" aria-pressed={offline} onClick={() => setOffline(!offline)}>
          {offline ? '恢复信号' : '模拟没信号'}
        </button>
      </header>
      <div className="phone">
        <SafeAreaProvider>
          <Phone key={user} />
        </SafeAreaProvider>
      </div>
      <p>演示版：人名、工地和记录都是虚构的，刷新就还原，没有接 AI。工人和老板看的是同一份数据。</p>
    </>
  );
}

void signInAs('zhang').then(() =>
  createRoot(document.getElementById('root')!).render(
    <Demo />,
  ),
);
