import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import "./globals.css";

export const metadata: Metadata = {
  title: "SparkyTalk",
  description: "AI 派工与进度管理",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <AuthShell>{children}</AuthShell>
      </body>
    </html>
  );
}
