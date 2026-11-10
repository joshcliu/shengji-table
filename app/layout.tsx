import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Shengji Table — 升级",
  description:
    "A table for friends and bots. Play four-player Shengji, with full hands, tractors, and room links.",
  icons: { icon: "/favicon.svg" },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
