import type { Metadata } from "next";
import type { ReactNode } from "react";
// 字型一律從 npm 套件本地載入：Google Fonts 版本在 build 時要連網，會讓乾淨 build 失敗。
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import localFont from "next/font/local";
import { AppShell } from "@/components/app-shell";
import "./globals.css";

const plusJakarta = localFont({
  src: "../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
  variable: "--font-plus-jakarta-sans",
  weight: "200 800",
});

export const metadata: Metadata = {
  title: { default: "T-Pass Meeting", template: "%s｜T-Meeting" },
  description: "會議輔助系統：會議記錄、簽到與表決。",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="zh-Hant"
      className={`${GeistSans.variable} ${GeistMono.variable} ${plusJakarta.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background font-medium text-foreground">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
