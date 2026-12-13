import type { Metadata, Viewport } from "next";
import { Lexend, Fredoka } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import "./globals.css";

const lexend = Lexend({
  subsets: ["latin"],
  variable: "--font-lexend",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const fredoka = Fredoka({
  subsets: ["latin"],
  variable: "--font-fredoka",
  weight: ["500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "KindVoice — Calm AAC Communication & Non-Verbal Phonics",
  description:
    "A sensory-safe AAC communication board, distress & pain toolkit, visual schedule, and UK Synthetic Phonics learning studio designed for non-verbal autistic children and their families.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "KindVoice",
  },
};

export const viewport: Viewport = {
  themeColor: "#1F6F78",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-GB" className={`${lexend.variable} ${fredoka.variable}`}>
      <body className="font-sans antialiased bg-[var(--kv-bg)] text-[var(--kv-ink)] selection:bg-[#1F6F78]/20">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
