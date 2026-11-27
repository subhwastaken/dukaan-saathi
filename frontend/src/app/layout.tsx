import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Geist_Mono } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Dukaan Saathi (दुकान साथी) — Voice Kirana Co-Pilot",
  description:
    "Autonomous Indic voice ordering, multi-agent credit negotiation, and deterministic Khata ledger for Indian Kiranas. Built for Diwali Festiverse 2026.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <body
        className={`${plusJakarta.variable} ${geistMono.variable} min-h-full bg-[#FAFCFF] text-[#13121E] font-sans antialiased selection:bg-indigo-500/15 selection:text-indigo-700`}
      >
        {children}
      </body>
    </html>
  );
}
