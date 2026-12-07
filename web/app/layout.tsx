import type { Metadata, Viewport } from "next";
import { Noto_Sans } from "next/font/google";
import { Header } from "./brand";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

const sans = Noto_Sans({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Taurus (Testnet)",
  description: "Launch and trade tokens whose trading rules your browser checks on every input.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Header />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
