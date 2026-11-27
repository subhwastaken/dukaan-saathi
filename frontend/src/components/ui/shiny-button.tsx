"use client";

import type React from "react";
import { cn } from "@/lib/utils";

export type ShinyButtonVariant =
  | "blue"
  | "indigo"
  | "saffron"
  | "emerald"
  | "rose";

export type ShinyButtonSize = "sm" | "md" | "lg";

const VARIANT_STYLES: Record<
  ShinyButtonVariant,
  {
    bg: string;
    bgSubtle: string;
    highlight: string;
    highlightSubtle: string;
  }
> = {
  blue: {
    bg: "#0b1224",
    bgSubtle: "#16203a",
    highlight: "#2563eb",
    highlightSubtle: "#60a5fa",
  },
  indigo: {
    bg: "#13121e",
    bgSubtle: "#222036",
    highlight: "#6366f1",
    highlightSubtle: "#a5b4fc",
  },
  saffron: {
    bg: "#1c1005",
    bgSubtle: "#321d0c",
    highlight: "#f97316",
    highlightSubtle: "#fdba74",
  },
  emerald: {
    bg: "#061b14",
    bgSubtle: "#0f2e23",
    highlight: "#10b981",
    highlightSubtle: "#6ee7b7",
  },
  rose: {
    bg: "#1f0910",
    bgSubtle: "#36121d",
    highlight: "#f43f5e",
    highlightSubtle: "#fda4af",
  },
};

const SIZE_CLASSES: Record<ShinyButtonSize, string> = {
  sm: "px-4 py-2 text-xs",
  md: "px-5 py-3 text-xs",
  lg: "px-7 py-3.5 text-sm",
};

interface ShinyButtonProps {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  variant?: ShinyButtonVariant;
  size?: ShinyButtonSize;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  style?: React.CSSProperties;
}

export function ShinyButton({
  children,
  onClick,
  className = "",
  variant = "blue",
  size = "md",
  disabled = false,
  type = "button",
  style,
}: ShinyButtonProps) {
  const palette = VARIANT_STYLES[variant];
  const cssVars = {
    "--shiny-cta-bg": palette.bg,
    "--shiny-cta-bg-subtle": palette.bgSubtle,
    "--shiny-cta-highlight": palette.highlight,
    "--shiny-cta-highlight-subtle": palette.highlightSubtle,
    ...style,
  } as React.CSSProperties;

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      style={cssVars}
      className={cn(
        "shiny-cta",
        SIZE_CLASSES[size],
        disabled && "opacity-65 pointer-events-none",
        className
      )}
    >
      <span className="inline-flex items-center justify-center gap-2">
        {children}
      </span>
    </button>
  );
}

export default ShinyButton;
