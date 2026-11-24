"use client";

import * as React from "react";
import type { GeneratingOrbProps } from "./types";

export function GeneratingOrbCanvas({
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
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;
    let startTime = Date.now();

    const render = () => {
      const now = Date.now();
      const t = ((now - startTime) / 1000) * speed;

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const radius = (w * 0.36) + Math.sin(t * 2) * (w * 0.02);

      ctx.clearRect(0, 0, w, h);

      // Outer radial aura
      const aura = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, radius * 1.35);
      aura.addColorStop(0, haloColor);
      aura.addColorStop(0.6, haloColorAlt);
      aura.addColorStop(1, "transparent");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.35, 0, Math.PI * 2);
      ctx.fill();

      // Orbital wave points
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.8);
      ctx.strokeStyle = haloColorAlt;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Main core sphere
      const grad = ctx.createRadialGradient(
        cx - radius * 0.25,
        cy - radius * 0.25,
        radius * 0.1,
        cx,
        cy,
        radius
      );
      grad.addColorStop(0, highlightColor);
      grad.addColorStop(0.35, haloColor);
      grad.addColorStop(0.7, coreColor);
      grad.addColorStop(1, coreColorAlt);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Center text
      if (showText && text) {
        ctx.fillStyle = textColor;
        ctx.font = `bold ${Math.max(12, Math.round(size * 0.08))}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0,0,0,0.6)";
        ctx.shadowBlur = 6;
        ctx.fillText(text, cx, cy);
        ctx.shadowBlur = 0;
      }

      if (playback === "play") {
        animId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      cancelAnimationFrame(animId);
    };
  }, [
    size,
    speed,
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
      className={`select-none ${className}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        ...style,
      }}
    />
  );
}
