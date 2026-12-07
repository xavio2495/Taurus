import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Taurus (testnet demo)",
  description: "Token launch rules your browser checks on every input.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
