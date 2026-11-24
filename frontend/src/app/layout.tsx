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
  description: "Autonomous Indic voice ordering, multi-agent credit negotiation, and deterministic Khata ledger for Indian Kiranas. Built for Diwali Festiverse 2026.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark h-full">
      <body className={`${geistSans.variable} ${geistMono.variable} min-h-full bg-[#05070e] text-slate-100 font-sans antialiased selection:bg-sky-500/25 selection:text-sky-300`}>
        {children}
      </body>
    </html>
  );
}
