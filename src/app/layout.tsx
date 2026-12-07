import type { ReactNode } from "react";

export const metadata = {
  title: "Crystal People (Lite)",
  description: "Monthly performance check-in workspace",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
