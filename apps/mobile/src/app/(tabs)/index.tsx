import { addDays, dayName, nzDate, nzMinutes, shortDate } from '@sparkytalk/shared';
import { useState } from 'react';

import { BossDay } from '@/components/boss-day';
import { CountTasks } from '@/components/count-tasks';
import { MyJobs, WhereAmI, useNow } from '@/components/my-day';
import { Screen } from '@/components/screen';
import { Segmented } from '@/components/ui';
import { useBoard, useCountTasks, useMyDay, useSites, useStaff } from '@/lib/data';
import { useSession } from '@/lib/session';

function useDayChoice() {
  const today = nzDate(useNow());
  const [offset, setOffset] = useState<'-1' | '0' | '1'>('0');
  return { offset, setOffset, today, date: addDays(today, Number(offset)) };
}

function greeting() {
  const hour = Math.floor(nzMinutes(new Date()) / 60);
  return hour < 5 ? '夜里好' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
}

function WorkerHome({ name }: { name: string }) {
  const { offset, setOffset, today, date } = useDayChoice();
  const now = useMyDay(today);
  const my = useMyDay(date);
  const sites = useSites();
  return (
    <Screen title={`${greeting()}，${name}`} subtitle={`${shortDate(date)} ${dayName(date)}`} loads={[my, sites]}>
      <CountTasks />
      {now.day && <WhereAmI visits={now.day.visits} sites={sites.sites} />}
      <Segmented
        label="哪一天"
        value={offset}
        onChange={setOffset}
        options={[
          { key: '0', label: '今天' },
          { key: '1', label: '明天' },
        ]}
      />
      <MyJobs my={my} sites={sites.sites} date={date} />
    </Screen>
  );
}

function BossHome({ name }: { name: string }) {
  const { offset, setOffset, today, date } = useDayChoice();
  const board = useBoard(date);
  const staff = useStaff();
  const sites = useSites();
  const { tasks } = useCountTasks();
  // Many owners work on site themselves.
  const now = useMyDay(today);
  const my = useMyDay(date);
  return (
    <Screen
      title={`${greeting()}，${name}`}
      subtitle={`${shortDate(date)} ${dayName(date)}`}
      loads={[board, staff, sites, my]}>
      <Segmented
        label="哪一天"
        value={offset}
        onChange={setOffset}
        options={[
          { key: '-1', label: '昨天' },
          { key: '0', label: '今天' },
          { key: '1', label: '明天' },
        ]}
      />
      <CountTasks />
      {now.day && <WhereAmI visits={now.day.visits} sites={sites.sites} />}
      <MyJobs my={my} sites={sites.sites} date={date} hideEmpty />
      {board.day && staff.staff && sites.sites && (
        <BossDay date={date} day={board.day} staff={staff.staff} sites={sites.sites} tasks={tasks ?? []} />
      )}
    </Screen>
  );
}

export default function TodayScreen() {
  const user = useSession()?.user;
  if (!user) return null;
  const name = user.name.split(' ')[0]!;
  return user.role === 'worker' ? <WorkerHome name={name} /> : <BossHome name={name} />;
}
