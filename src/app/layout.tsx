import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/instrument-serif/400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Luna Harst — Photographer",
  description: "Photography portfolio by Luna Harst.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
