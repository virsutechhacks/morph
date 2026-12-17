import { TooltipProvider } from "@morph/design-system";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeSync } from "../components/theme-sync";
import "./globals.css";

export const metadata: Metadata = { title: "MORPH" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeSync />
        <TooltipProvider delayDuration={400}>{children}</TooltipProvider>
      </body>
    </html>
  );
}
