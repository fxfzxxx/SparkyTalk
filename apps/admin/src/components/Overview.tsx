"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  attentionItems,
  nzDate,
  type CountTask,
  type EmployeeRow,
  type SiteRow,
  type AttentionItem,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { useDataChanged } from "@/lib/events";

interface Overview {
  sites: SiteRow[];
  staff: EmployeeRow[];
  tasks: CountTask[];
  /** Today's items, whatever day the open page shows. */
  attention: AttentionItem[];
}

const OverviewContext = createContext<Overview | null>(null);

/** Company-wide data behind the navigation counts, search and notifications; null while loading. */
export const useOverview = () => useContext(OverviewContext);

export function OverviewProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Overview | null>(null);
  const load = useCallback(() => {
    const date = nzDate();
    Promise.all([api.sites(), api.employees(), api.board(date), api.countTasks()])
      .then(([sites, staff, { plan, visits }, tasks]) =>
        setData({ sites, staff, tasks, attention: attentionItems({ date, plan, visits, staff, sites, tasks }) }),
      )
      .catch(() => undefined); // the open page reports connection problems
  }, []);
  useEffect(load, [load]);
  useDataChanged(load);
  return <OverviewContext value={data}>{children}</OverviewContext>;
}
