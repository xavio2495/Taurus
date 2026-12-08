import type { Metadata, Viewport } from "next";
import { Noto_Sans } from "next/font/google";
import { Header } from "./brand";
import { Footer } from "./footer";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { Theme } from "./theme";

const sans = Noto_Sans({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Taurus (Testnet)",
  description: "Launch and trade tokens whose trading rules your browser checks on every input.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  // the theme class is set by a script before React runs, hence suppressHydrationWarning
  return (
    <html lang="en" className={`${sans.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Theme>
          <Header />
          {children}
          <Footer />
          <Toaster />
        </Theme>
      </body>
    </html>
  );
}
