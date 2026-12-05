import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dukaan Saathi (दुकान साथी) — Voice Kirana Co-Pilot",
  description:
    "Autonomous Indic voice ordering, Razorpay UPI checkout, and deterministic Bahi-Khata ledger for neighborhood Indian kirana stores.",
};

export default function LandingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
