import { createRoot } from "react-dom/client";
import EmployeesPage from "../src/app/employees/page";
import BoardPage from "../src/app/page";
import InventoryPage from "../src/app/inventory/page";
import ReportsPage from "../src/app/reports/page";
import SchedulePage from "../src/app/schedule/page";
import SitePage from "../src/app/sites/[id]/page";
import SitesPage from "../src/app/sites/page";
import { AuthShell } from "../src/components/AuthShell";
import { usePathname } from "./navigation";

function Page() {
  const path = usePathname();
  if (path === "/schedule") return <SchedulePage />;
  if (path === "/employees") return <EmployeesPage />;
  if (path === "/inventory") return <InventoryPage />;
  if (path === "/reports") return <ReportsPage />;
  if (path === "/sites") return <SitesPage />;
  if (path.startsWith("/sites/")) return <SitePage key={path} />;
  return <BoardPage />;
}

createRoot(document.getElementById("root")!).render(
  <>
    <p className="demo-note">演示版：人名、工地和记录都是虚构的，可以随便改，刷新页面就还原。没有接 AI。</p>
    <AuthShell>
      <Page />
    </AuthShell>
  </>,
);
