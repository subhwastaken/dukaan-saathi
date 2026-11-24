"use client";

import React, { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  attachGpuGate,
  deferUntilVisible,
} from "@/components/ui/orb-bloop-utils/gpu-runtime";
import { logger } from "@/components/ui/orb-bloop-utils/logger";
import {
  BloopState,
  type OrbBloopProps,
} from "@/components/ui/orb-bloop-utils/types";
import { useOrbAudio } from "@/components/ui/orb-bloop-utils/use-orb-audio";
import { BLOOP_WGSL } from "@/components/ui/orb-bloop-utils/bloop-wgsl";

export function OrbBloop({
  audioMode = "ambient",
  audioElement,
  audioSrc,
  state = BloopState.idle,
  bloopColorMain = [0.1, 0.5, 1.0],
  bloopColorLow = [0.1, 0.2, 0.8],
  bloopColorMid = [0.2, 0.4, 0.9],
  bloopColorHigh = [0.5, 0.8, 1.0],
  size = 144,
  watercolorStrength = 0.5,
  watercolorAnimated = false,
  className = "",
  style,
}: OrbBloopProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioAnalyzerRef = useOrbAudio(audioMode, audioElement, audioSrc);
  const startTime = useRef(0);
  const stateTrackingRef = useRef({ current: state, enteredAt: 0 });
  const audioAverageRef = useRef([0, 0, 0, 0]);
  const cumulativeAudioRef = useRef([0, 0, 0, 0]);
  const lastTimeRef = useRef(0);
  const propsRef = useRef({
    state,
    audioMode,
    bloopColorMain,
    bloopColorLow,
    bloopColorMid,
    bloopColorHigh,
    watercolorStrength,
    watercolorAnimated,
  });
  propsRef.current = {
    state,
    audioMode,
    bloopColorMain,
    bloopColorLow,
    bloopColorMid,
    bloopColorHigh,
    watercolorStrength,
    watercolorAnimated,
  };

  useEffect(() => {
    startTime.current = Date.now();
    lastTimeRef.current = Date.now();
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    let disposeGpu: (() => void) | undefined;
    let disposeGate: (() => void) | undefined;
    let disposeDefer: (() => void) | undefined;
    let fallbackAnimFrame: number | null = null;

    // Canvas 2D Fallback for environments where WebGPU is unavailable
    function startCanvas2DFallback() {
      const ctx = canvas?.getContext("2d");
      if (!ctx || !canvas) return;

      const render = () => {
        if (cancelled) return;
        const now = Date.now();
        const time = (now - startTime.current) / 1000;
        const p = propsRef.current;

        let micLevel = 0.1;
        if (audioAnalyzerRef.current) {
          audioAnalyzerRef.current.update();
          micLevel = audioAnalyzerRef.current.allAvg / 255;
        } else if (p.audioMode === "ambient") {
          micLevel = Math.sin(time * 2.5) * 0.12 + 0.18;
        }

        const w = canvas.width;
        const h = canvas.height;
        const cx = w / 2;
        const cy = h / 2;
        const baseRadius = (w * 0.32) + (micLevel * 45);

        ctx.clearRect(0, 0, w, h);

        // State-responsive pulse speed and coloring
        const speed = p.state === BloopState.speak ? 3.0 : p.state === BloopState.think ? 2.0 : 1.2;
        const pulseTime = time * speed;

        // Outer glow
        const glowRad = baseRadius * 1.35;
        const glow = ctx.createRadialGradient(cx, cy, baseRadius * 0.5, cx, cy, glowRad);
        const rgbMain = p.bloopColorMain.map((c) => Math.round(c * 255)).join(",");
        const rgbHigh = p.bloopColorHigh.map((c) => Math.round(c * 255)).join(",");
        const rgbLow = p.bloopColorLow.map((c) => Math.round(c * 255)).join(",");

        glow.addColorStop(0, `rgba(${rgbHigh}, 0.85)`);
        glow.addColorStop(0.5, `rgba(${rgbMain}, 0.55)`);
        glow.addColorStop(1, `rgba(${rgbLow}, 0)`);

        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, glowRad, 0, Math.PI * 2);
        ctx.fill();

        // Inner fluid organic blobs
        for (let blob = 0; blob < 3; blob++) {
          ctx.beginPath();
          const points = 32;
          const offsetAngle = (blob * Math.PI * 2) / 3;
          for (let i = 0; i <= points; i++) {
            const theta = (i / points) * Math.PI * 2;
            const wave = Math.sin(theta * 4 + pulseTime + offsetAngle) * (12 + micLevel * 20) +
                         Math.cos(theta * 2 - pulseTime * 0.8) * (8 + micLevel * 15);
            const r = baseRadius * (0.85 + blob * 0.08) + wave;
            const x = cx + Math.cos(theta) * r;
            const y = cy + Math.sin(theta) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.fillStyle = `rgba(${blob === 0 ? rgbHigh : blob === 1 ? rgbMain : rgbLow}, ${0.45 - blob * 0.12})`;
          ctx.fill();
        }

        fallbackAnimFrame = requestAnimationFrame(render);
      };
      fallbackAnimFrame = requestAnimationFrame(render);
    }

    async function mount() {
      // Check if WebGPU is supported by the client browser
      if (typeof navigator === "undefined" || !("gpu" in navigator) || !navigator.gpu) {
        logger.info("WebGPU not supported in browser, using smooth 2D canvas fallback");
        startCanvas2DFallback();
        return;
      }

      try {
        const { init, effect, surface, frameLoop } = await import("vgpu");
        if (cancelled || !canvasRef.current) return;
        const gpu = await init();
        if (cancelled) {
          gpu.dispose();
          return;
        }

        const canvasEl = canvasRef.current;
        if (!canvasEl) return;
        const gate = attachGpuGate(canvasEl);
        disposeGate = gate.dispose;
        if (gate.state.lowPower) {
          canvasEl.width = 160;
          canvasEl.height = 160;
        }
        const canvasSurface = surface(gpu, canvasEl, {
          format: "bgra8unorm",
          alphaMode: "premultiplied",
          ...(gate.state.lowPower ? { dpr: 1 } : {}),
        });
        const fx = effect(gpu, BLOOP_WGSL as any, { blend: "premultiplied" });
        let lastDraw = 0;
        const loop = frameLoop(gpu, (frame) => {
          if (gate.state.paused) return;
          const now = Date.now();
          if (gate.frameMs && now - lastDraw < gate.frameMs) return;
          lastDraw = now;
          const time = (now - startTime.current) / 1000;
          let avg = [0, 0, 0, 0];
          let micLevel = 0;
          if (audioAnalyzerRef.current) {
            audioAnalyzerRef.current.update();
            const a = audioAnalyzerRef.current;
            avg = [
              a.allAvg / 255,
              a.lowAvg / 255,
              a.midAvg / 255,
              a.highAvg / 255,
            ];
            micLevel = avg[0];
          } else if (propsRef.current.audioMode === "ambient") {
            micLevel = Math.sin(time * 2.0) * 0.1 + 0.1;
            avg = [micLevel, micLevel * 0.6, micLevel * 0.4, micLevel];
          }
          const dt = Math.min(now - lastTimeRef.current, 100) / 1000;
          lastTimeRef.current = now;
          for (let i = 0; i < 4; i++) {
            audioAverageRef.current[i] +=
              (avg[i] - audioAverageRef.current[i]) * 0.55;
            cumulativeAudioRef.current[i] +=
              audioAverageRef.current[i] * (60 * dt) * 0.25;
          }
          const p = propsRef.current;
          const activeState = p.state;
          if (stateTrackingRef.current.current !== activeState) {
            stateTrackingRef.current.current = activeState;
            stateTrackingRef.current.enteredAt = time;
          }
          const enteredAt = stateTrackingRef.current.enteredAt;

          fx.set({
            ubo: {
              time,
              micLevel,
              stateListen: activeState === BloopState.listen ? 1 : 0,
              listenTimestamp: activeState === BloopState.listen ? enteredAt : 0,
              stateThink: activeState === BloopState.think ? 1 : 0,
              thinkTimestamp: activeState === BloopState.think ? enteredAt : 0,
              stateSpeak: activeState === BloopState.speak ? 1 : 0,
              speakTimestamp: activeState === BloopState.speak ? enteredAt : 0,
              avgMag: audioAverageRef.current,
              cumulativeAudio: cumulativeAudioRef.current,
              viewport: [
                canvasRef.current?.width || size,
                canvasRef.current?.height || size,
              ],
              watercolorStrength: gate.state.lowPower ? 0 : p.watercolorStrength,
              watercolorAnimated: 0,
              bloopColorMain: [...p.bloopColorMain, 1],
              bloopColorLow: [...p.bloopColorLow, 1],
              bloopColorMid: [...p.bloopColorMid, 1],
              bloopColorHigh: [...p.bloopColorHigh, 1],
            },
          });
          frame.pass({ target: canvasSurface, clear: [0, 0, 0, 0] }, fx);
        });
        stop = () => loop.stop();
        disposeGpu = () => gpu.dispose();
      } catch (err) {
        logger.warn("WebGPU initialization failed, switching to 2D canvas fallback:", err);
        startCanvas2DFallback();
      }
    }

    disposeDefer = deferUntilVisible(canvas, () => {
      mount().catch((error) => {
        logger.error("OrbBloop WebGPU init failed, switching to fallback:", error);
        startCanvas2DFallback();
      });
    });

    return () => {
      cancelled = true;
      if (fallbackAnimFrame) cancelAnimationFrame(fallbackAnimFrame);
      disposeDefer?.();
      stop?.();
      disposeGate?.();
      disposeGpu?.();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={512}
      height={512}
      className={cn("aspect-square", className)}
      style={{
        width: size !== undefined ? `${size}px` : "100%",
        height: size !== undefined ? `${size}px` : "100%",
        ...style,
      }}
    />
  );
}

export default OrbBloop;
