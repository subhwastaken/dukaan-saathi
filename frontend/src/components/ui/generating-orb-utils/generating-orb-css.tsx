"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import type { GeneratingOrbProps } from "./types";

export function GeneratingOrbCss({
  size = 240,
  depth = 1.0,
  speed = 2.0,
  duration = 2000,
  stagger = 100,
  pop = 1.15,
  restOpacity = 0.4,
  textSize = 1.2,
  tracking = 0,
  text = "Generating",
  showText = true,
  highlightColor = "#ffffff",
  haloColor = "#ad5fff",
  coreColor = "#471eec",
  haloColorAlt = "#d60a47",
  coreColorAlt = "#311e80",
  textColor = "#ffffff",
  playback = "play",
  className = "",
  style,
}: GeneratingOrbProps) {
  const isPlaying = playback === "play";
  const scale = (size / 180) * depth;
  const spinSeconds = Math.max(0.4, speed);
  const letters = React.useMemo(() => Array.from(text || ""), [text]);

  const orbVars = {
    "--orb-s": scale,
    "--orb-highlight": highlightColor,
    "--orb-halo": haloColor,
    "--orb-core": coreColor,
    "--orb-halo-alt": haloColorAlt,
    "--orb-core-alt": coreColorAlt,
    "--orb-pop": pop,
    "--orb-rest-opacity": restOpacity,
    "--orb-spin": `${spinSeconds}s`,
    "--orb-duration": `${duration}ms`,
  } as React.CSSProperties;

  return (
    <div
      className={cn(
        "relative flex items-center justify-center rounded-full select-none",
        className
      )}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        fontSize: `${Math.max(12, size * 0.08)}px`,
        ...orbVars,
        ...style,
      }}
    >
      {/* Glassy rotating chromatic inset-shadow sphere */}
      <div
        className="generating-orb-sphere absolute inset-0 rounded-full pointer-events-none"
        style={{
          animationPlayState: isPlaying ? "running" : "paused",
        }}
      />

      {/* Per-letter staggered pulsing text */}
      {showText && letters.length > 0 ? (
        <div
          className="relative z-10 flex items-center justify-center font-light select-none"
          style={{
            color: textColor,
            fontSize: `${textSize}em`,
            letterSpacing: `${tracking}em`,
          }}
        >
          {letters.map((char, idx) => (
            <span
              key={`${char}-${idx}`}
              className="generating-orb-letter inline-block"
              style={{
                animationDelay: `${idx * stagger}ms`,
                animationPlayState: isPlaying ? "running" : "paused",
                whiteSpace: char === " " ? "pre" : "normal",
              }}
            >
              {char}
            </span>
          ))}
        </div>
      ) : null}

      <style jsx>{`
        .generating-orb-sphere {
          background-color: transparent;
          animation: generating-orb-rotate var(--orb-spin) linear infinite;
        }

        .generating-orb-letter {
          opacity: var(--orb-rest-opacity);
          animation: generating-orb-letter-anim var(--orb-duration) infinite;
        }

        @keyframes generating-orb-rotate {
          0% {
            transform: rotate(90deg);
            box-shadow:
              0 calc(10px * var(--orb-s)) calc(20px * var(--orb-s)) 0 var(--orb-highlight) inset,
              0 calc(20px * var(--orb-s)) calc(30px * var(--orb-s)) 0 var(--orb-halo) inset,
              0 calc(60px * var(--orb-s)) calc(60px * var(--orb-s)) 0 var(--orb-core) inset;
          }
          50% {
            transform: rotate(270deg);
            box-shadow:
              0 calc(10px * var(--orb-s)) calc(20px * var(--orb-s)) 0 var(--orb-highlight) inset,
              0 calc(20px * var(--orb-s)) calc(20px * var(--orb-s)) 0 var(--orb-halo-alt) inset,
              0 calc(40px * var(--orb-s)) calc(60px * var(--orb-s)) 0 var(--orb-core-alt) inset;
          }
          100% {
            transform: rotate(450deg);
            box-shadow:
              0 calc(10px * var(--orb-s)) calc(20px * var(--orb-s)) 0 var(--orb-highlight) inset,
              0 calc(20px * var(--orb-s)) calc(30px * var(--orb-s)) 0 var(--orb-halo) inset,
              0 calc(60px * var(--orb-s)) calc(60px * var(--orb-s)) 0 var(--orb-core) inset;
          }
        }

        @keyframes generating-orb-letter-anim {
          0%,
          100% {
            opacity: var(--orb-rest-opacity);
            transform: translateY(0) scale(1);
          }
          20% {
            opacity: 1;
            transform: scale(var(--orb-pop));
          }
          40% {
            opacity: calc(var(--orb-rest-opacity) + 0.3);
            transform: translateY(0) scale(1);
          }
        }
      `}</style>
    </div>
  );
}
