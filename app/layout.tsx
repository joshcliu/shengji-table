import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Shengji Table — 升级",
  description:
    "Play four-player Shengji or Finding Friends for three to six players, with friends and bots.",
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
