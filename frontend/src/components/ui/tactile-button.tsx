"use client";

import type React from "react";
import { cn } from "@/lib/utils";

export type TactileButtonVariant = "amber" | "emerald" | "indigo";

const VARIANT_CLASSES: Record<TactileButtonVariant, string> = {
  amber:
    "bg-gradient-to-b from-[#FFF9F0] via-[#FFEDD5] to-[#FED7AA] text-[#9A3412] border border-[#FDBA74]/90 " +
    "shadow-[0_3px_0_0_#EA580C,0_10px_22px_-8px_rgba(234,88,12,0.32),inset_0_1.5px_0_rgba(255,255,255,0.95)] " +
    "hover:brightness-[1.02] hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_#EA580C,0_14px_26px_-8px_rgba(234,88,12,0.4),inset_0_1.5px_0_rgba(255,255,255,1)] " +
    "active:translate-y-[2px] active:shadow-[0_1px_0_0_#EA580C,0_3px_8px_-4px_rgba(234,88,12,0.28),inset_0_2px_4px_rgba(154,52,18,0.12)]",
  emerald:
    "bg-gradient-to-b from-[#34D399] via-[#10B981] to-[#059669] text-white border border-[#6EE7B7]/60 " +
    "shadow-[0_3px_0_0_#047857,0_10px_24px_-8px_rgba(5,150,105,0.48),inset_0_1.5px_0_rgba(255,255,255,0.45)] " +
    "hover:brightness-105 hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_#047857,0_14px_28px_-8px_rgba(5,150,105,0.58),inset_0_1.5px_0_rgba(255,255,255,0.55)] " +
    "active:translate-y-[2px] active:shadow-[0_1px_0_0_#047857,0_3px_8px_-4px_rgba(5,150,105,0.35),inset_0_2px_4px_rgba(6,78,59,0.25)]",
  indigo:
    "bg-gradient-to-b from-[#6366F1] via-[#4F46E5] to-[#4338CA] text-white border border-[#A5B4FC]/55 " +
    "shadow-[0_3px_0_0_#312E81,0_10px_24px_-8px_rgba(79,70,229,0.48),inset_0_1.5px_0_rgba(255,255,255,0.4)] " +
    "hover:brightness-105 hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_#312E81,0_14px_28px_-8px_rgba(79,70,229,0.56),inset_0_1.5px_0_rgba(255,255,255,0.5)] " +
    "active:translate-y-[2px] active:shadow-[0_1px_0_0_#312E81,0_3px_8px_-4px_rgba(79,70,229,0.35),inset_0_2px_4px_rgba(30,27,75,0.25)]",
};

interface TactileButtonProps {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: TactileButtonVariant;
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit" | "reset";
}

export function TactileButton({
  children,
  onClick,
  variant = "emerald",
  disabled = false,
  className = "",
  type = "button",
}: TactileButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "glass-sheen relative inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-bold tracking-tight transition-all duration-150 select-none cursor-pointer",
        VARIANT_CLASSES[variant],
        disabled &&
          "opacity-55 saturate-[0.7] pointer-events-none shadow-[0_2px_0_0_rgba(148,163,184,0.45),inset_0_1px_0_rgba(255,255,255,0.75)]",
        className
      )}
    >
      {children}
    </button>
  );
}

export default TactileButton;
