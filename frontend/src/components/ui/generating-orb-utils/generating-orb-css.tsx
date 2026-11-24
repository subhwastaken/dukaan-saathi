"use client";

import * as React from "react";
import type { GeneratingOrbProps } from "./types";

export function GeneratingOrbCss({
  size = 240,
  speed = 2.0,
  text = "Generating",
  showText = true,
  highlightColor = "#ffffff",
  haloColor = "#f59e0b",
  coreColor = "#d97706",
  haloColorAlt = "#fbbf24",
  coreColorAlt = "#b45309",
  textColor = "#ffffff",
  playback = "play",
  className = "",
  style,
}: GeneratingOrbProps) {
  const isPlaying = playback === "play";
  const animationDuration = `${Math.max(0.5, 4 / speed)}s`;

  return (
    <div
      className={`relative flex items-center justify-center select-none overflow-visible ${className}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        ...style,
      }}
    >
      {/* Outer ambient pulsing halo */}
      <div
        className="absolute inset-0 rounded-full blur-2xl opacity-50 transition-all duration-700 pointer-events-none"
        style={{
          background: `radial-gradient(circle, ${haloColor} 0%, ${haloColorAlt} 60%, transparent 100%)`,
          animation: isPlaying ? `generating-pulse ${animationDuration} ease-in-out infinite alternate` : "none",
        }}
      />

      {/* Rotating outer orbit ring */}
      <div
        className="absolute rounded-full border border-dashed opacity-40 pointer-events-none"
        style={{
          width: `${size * 0.95}px`,
          height: `${size * 0.95}px`,
          borderColor: haloColorAlt,
          animation: isPlaying ? `generating-spin ${animationDuration} linear infinite` : "none",
        }}
      />

      {/* Dense core gradient orb */}
      <div
        className="relative rounded-full flex items-center justify-center shadow-2xl transition-all duration-500 overflow-hidden"
        style={{
          width: `${size * 0.78}px`,
          height: `${size * 0.78}px`,
          background: `radial-gradient(circle at 35% 30%, ${highlightColor} 0%, ${haloColor} 25%, ${coreColor} 55%, ${coreColorAlt} 100%)`,
          boxShadow: `0 0 35px ${coreColor}88, inset 0 0 20px ${highlightColor}66`,
          animation: isPlaying ? `generating-breathe ${animationDuration} ease-in-out infinite alternate` : "none",
        }}
      >
        {/* Shimmer overlay wave */}
        <div
          className="absolute inset-0 opacity-40 pointer-events-none"
          style={{
            background: `linear-gradient(135deg, transparent 20%, ${highlightColor}88 50%, transparent 80%)`,
            animation: isPlaying ? `generating-shimmer ${animationDuration} ease-in-out infinite` : "none",
          }}
        />

        {/* Dynamic Center Text */}
        {showText && text ? (
          <div
            className="relative z-10 font-bold tracking-wider uppercase text-center px-3 drop-shadow-md"
            style={{
              color: textColor,
              fontSize: `${Math.max(11, size * 0.075)}px`,
              letterSpacing: "0.08em",
            }}
          >
            <span className="inline-block animate-pulse">{text}</span>
          </div>
        ) : null}
      </div>

      <style jsx>{`
        @keyframes generating-spin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }
        @keyframes generating-pulse {
          0% {
            transform: scale(0.92);
            opacity: 0.35;
          }
          100% {
            transform: scale(1.15);
            opacity: 0.65;
          }
        }
        @keyframes generating-breathe {
          0% {
            transform: scale(0.97);
          }
          100% {
            transform: scale(1.04);
          }
        }
        @keyframes generating-shimmer {
          0% {
            transform: translateX(-120%) translateY(-120%);
          }
          100% {
            transform: translateX(120%) translateY(120%);
          }
        }
      `}</style>
    </div>
  );
}
