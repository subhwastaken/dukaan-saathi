import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Dukaan Saathi (दुकान साथी) — Voice Kirana Co-Pilot",
  description: "Autonomous Indic voice ordering, multi-agent credit negotiation, and deterministic Bahi-Khata ledger for Indian Kiranas. Built for Diwali Festiverse 2026.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark h-full">
      <body className={`${geistSans.variable} ${geistMono.variable} min-h-full bg-zinc-950 text-zinc-100 font-sans antialiased selection:bg-amber-500/20 selection:text-amber-400`}>
        {children}
      </body>
    </html>
  );
}
