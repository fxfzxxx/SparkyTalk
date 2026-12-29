/** Stand-ins for next/link and next/navigation: the route lives in the page's #hash. */
import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";

const toHash = (path: string) =>
  path === "/" ? "#today" : `#${path.slice(1).replace(/^sites\//, "site-")}`;
const toPath = (hash: string) => {
  const name = hash.slice(1);
  if (name.startsWith("site-")) return `/sites/${name.slice(5)}`;
  return ["schedule", "sites", "employees", "inventory", "reports"].includes(name) ? `/${name}` : "/";
};

const subscribe = (fn: () => void) => {
  addEventListener("hashchange", fn);
  return () => removeEventListener("hashchange", fn);
};
export const usePathname = () => useSyncExternalStore(subscribe, () => toPath(location.hash));
export const useParams = () => ({ id: usePathname().split("/")[2] ?? "" });
export const useRouter = () => ({
  push: (path: string) => {
    location.hash = toHash(path);
  },
});

export default function Link({
  href,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a {...props} href={toHash(href)} />;
}
