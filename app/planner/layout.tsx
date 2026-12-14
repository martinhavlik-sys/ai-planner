import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

// Planner na iPhone: celá plocha displeja (bezpečné okraje cez env()), bez priblíženia pri ťuknutí do poľa
// a možnosť pridať na plochu ako samostatnú aplikáciu bez lišty Safari.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9eef8" },
    { media: "(prefers-color-scheme: dark)", color: "#0c111b" },
  ],
};

export const metadata: Metadata = {
  title: "AI Planner · TEST",
  manifest: "/planner.webmanifest",
  appleWebApp: { capable: true, title: "Planner TEST", statusBarStyle: "black-translucent" },
  icons: { apple: "/planner-icon-180.png" },
};

export default function PlannerLayout({ children }: { children: ReactNode }) {
  return children;
}
