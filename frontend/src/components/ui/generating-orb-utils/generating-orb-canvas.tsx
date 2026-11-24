"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import type { GeneratingOrbProps } from "./types";

export function GeneratingOrbCanvas({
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
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    const startTime = Date.now();
    const spinSeconds = Math.max(0.4, speed);

    const render = () => {
      const elapsed = Date.now() - startTime;
      const angle = ((elapsed / 1000) / spinSeconds) * Math.PI * 2 + Math.PI / 2;
      const phase = (Math.sin((elapsed / 1000 / spinSeconds) * Math.PI * 2) + 1) / 2;

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const r = w * 0.46;

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      // Rotating inner chromatic lighting matching CSS inset-shadow orb
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);

      const coreGrad = ctx.createRadialGradient(
        cx + dirX * r * 0.25 * depth,
        cy + dirY * r * 0.25 * depth,
        r * 0.15,
        cx,
        cy,
        r
      );
      coreGrad.addColorStop(0, "rgba(255,255,255,0.12)");
      coreGrad.addColorStop(0.55, phase > 0.5 ? haloColorAlt : haloColor);
      coreGrad.addColorStop(0.88, phase > 0.5 ? coreColorAlt : coreColor);
      coreGrad.addColorStop(1, highlightColor);

      ctx.fillStyle = coreGrad;
      ctx.fillRect(0, 0, w, h);

      // Luminous crescent rim highlight
      const rimGrad = ctx.createRadialGradient(
        cx - dirX * r * 0.35,
        cy - dirY * r * 0.35,
        r * 0.05,
        cx - dirX * r * 0.25,
        cy - dirY * r * 0.25,
        r * 0.85
      );
      rimGrad.addColorStop(0, highlightColor);
      rimGrad.addColorStop(0.4, "rgba(255,255,255,0.22)");
      rimGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = rimGrad;
      ctx.fillRect(0, 0, w, h);

      ctx.restore();

      // Staggered pulsing center letters
      if (showText && text) {
        const chars = Array.from(text);
        const fontPx = Math.max(16, size * 0.08 * textSize * 2);
        ctx.font = `300 ${fontPx}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const charGap = fontPx * (0.58 + tracking);
        const startX = cx - ((chars.length - 1) * charGap) / 2;

        chars.forEach((ch, idx) => {
          const cycle = ((elapsed - idx * stagger) % duration + duration) % duration;
          const pNorm = cycle / duration;
          const boost = pNorm < 0.2 ? pNorm / 0.2 : pNorm < 0.4 ? (0.4 - pNorm) / 0.2 : 0;
          const opacity = restOpacity + (1 - restOpacity) * boost;
          const sc = 1 + (pop - 1) * boost;

          ctx.save();
          ctx.translate(startX + idx * charGap, cy);
          ctx.scale(sc, sc);
          ctx.globalAlpha = opacity;
          ctx.fillStyle = textColor;
          ctx.fillText(ch, 0, 0);
          ctx.restore();
        });
      }

      if (playback === "play") {
        animId = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [
    size,
    depth,
    speed,
    duration,
    stagger,
    pop,
    restOpacity,
    textSize,
    tracking,
    text,
    showText,
    highlightColor,
    haloColor,
    coreColor,
    haloColorAlt,
    coreColorAlt,
    textColor,
    playback,
  ]);

  return (
    <canvas
      ref={canvasRef}
      width={size * 2}
      height={size * 2}
      className={cn("rounded-full select-none", className)}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        ...style,
      }}
    />
  );
}
