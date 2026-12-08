import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Crystal People (Lite) — Monthly Check-Ins",
  description:
    "Monthly performance check-in workspace for managers and employees.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
