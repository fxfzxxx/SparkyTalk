"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { nzDate, type EmployeeRow, type SiteRow } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { attentionItems, type AttentionItem } from "@/lib/attention";
import { useDataChanged } from "@/lib/events";

interface Overview {
  sites: SiteRow[];
  staff: EmployeeRow[];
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
    Promise.all([api.sites(), api.employees(), api.board(date)])
      .then(([sites, staff, { plan, visits }]) =>
        setData({ sites, staff, attention: attentionItems({ date, plan, visits, staff, sites }) }),
      )
      .catch(() => undefined); // the open page reports connection problems
  }, []);
  useEffect(load, [load]);
  useDataChanged(load);
  return <OverviewContext value={data}>{children}</OverviewContext>;
}
