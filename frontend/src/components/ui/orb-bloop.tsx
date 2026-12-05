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
  micStream,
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
  const audioAnalyzerRef = useOrbAudio(audioMode, audioElement, audioSrc, micStream);
  const startTime = useRef(0);
  const stateTrackingRef = useRef({ current: state, enteredAt: 0 });
  const audioAverageRef = useRef([0, 0, 0, 0]);
  const smoothMicRef = useRef(0);
  const peakRef = useRef(0.2);
  const smoothStateRef = useRef({ listen: 0, think: 0, speak: 0 });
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
  useEffect(() => {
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
  }, [
    state,
    audioMode,
    bloopColorMain,
    bloopColorLow,
    bloopColorMid,
    bloopColorHigh,
    watercolorStrength,
    watercolorAnimated,
  ]);

  useEffect(() => {
    startTime.current = Date.now();
    lastTimeRef.current = Date.now();
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    let disposeGpu: (() => void) | undefined;
    let disposeGate: (() => void) | undefined;
    let fallbackAnimFrame: number | null = null;

    // Smooth clipped cloud-sphere Canvas 2D fallback only if WebGPU is unavailable
    function startCanvas2DFallback() {
      const ctx = canvas?.getContext("2d");
      if (!ctx || !canvas) return;

      const toRgb = (c: [number, number, number]) =>
        `${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}`;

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
          micLevel = Math.sin(time * 2.0) * 0.08 + 0.12;
        }

        const w = canvas.width;
        const h = canvas.height;
        const cx = w / 2;
        const cy = h / 2;
        const speed = p.state === BloopState.speak ? 1.3 : p.state === BloopState.listen ? 1.2 : 1.0;
        const t = time * speed;
        const r = w * 0.41 * (1 + Math.sin(t * 1.4) * 0.018 + micLevel * 0.18);

        ctx.clearRect(0, 0, w, h);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();

        // Base deep-to-main blue spherical gradient
        const base = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
        base.addColorStop(0, `rgb(${toRgb(p.bloopColorHigh)})`);
        base.addColorStop(0.45, `rgb(${toRgb(p.bloopColorMain)})`);
        base.addColorStop(1, `rgb(${toRgb(p.bloopColorLow)})`);
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, w, h);

        // Swirling internal watercolor cloud plumes
        const drawPlume = (ox: number, oy: number, rad: number, color: string) => {
          const g = ctx.createRadialGradient(ox, oy, rad * 0.05, ox, oy, rad);
          g.addColorStop(0, color);
          g.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(ox, oy, rad, 0, Math.PI * 2);
          ctx.fill();
        };

        drawPlume(
          cx + Math.sin(t * 0.7) * r * 0.35,
          cy + Math.cos(t * 0.5) * r * 0.25 + r * 0.15,
          r * 0.85,
          `rgba(${toRgb(p.bloopColorMid)}, 0.75)`
        );
        drawPlume(
          cx + Math.cos(t * 0.9) * r * 0.32,
          cy - r * 0.38 + Math.sin(t * 0.8) * r * 0.12,
          r * 0.78,
          `rgba(${toRgb(p.bloopColorHigh)}, 0.85)`
        );
        // Bright soft cloud highlight at top crest (matches 21st.dev Bloop Orb preview)
        drawPlume(
          cx + Math.sin(t * 0.55) * r * 0.28,
          cy - r * 0.68,
          r * 0.75,
          "rgba(248, 253, 255, 0.95)"
        );
        drawPlume(
          cx - Math.cos(t * 0.65) * r * 0.25,
          cy - r * 0.6,
          r * 0.58,
          "rgba(235, 248, 255, 0.82)"
        );

        ctx.restore();
        fallbackAnimFrame = requestAnimationFrame(render);
      };
      fallbackAnimFrame = requestAnimationFrame(render);
    }

    async function mount() {
      if (typeof navigator === "undefined" || !("gpu" in navigator) || !navigator.gpu) {
        startCanvas2DFallback();
        return;
      }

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
      const fx = effect(gpu, BLOOP_WGSL, { blend: "premultiplied" });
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
        const p = propsRef.current;
        const activeState = p.state;

        // If LiveKit WebRTC audio isn't routed into audioElement during speak, drive a silky cadence envelope
        if (activeState === BloopState.speak && avg[0] < 0.02) {
          const cadence =
            0.22 +
            0.14 * Math.sin(time * 3.0) +
            0.09 * Math.sin(time * 4.6 + 1.1) +
            0.06 * Math.cos(time * 1.8);
          avg = [cadence, cadence * 0.85, cadence * 0.95, cadence * 0.75];
          micLevel = cadence;
        }

        // Live-cloud response: adaptive auto-gain (quiet and loud voices both fill the range),
        // fast attack so it reacts the instant you speak, soft release so it breathes like a cloud.
        const live = activeState === BloopState.listen || activeState === BloopState.speak;
        const rawPeak = Math.max(micLevel, avg[0], avg[1], avg[2], avg[3]);
        const peak = peakRef.current;
        peakRef.current = rawPeak > peak ? rawPeak : peak + (rawPeak - peak) * (1 - Math.exp(-dt / 2.5));
        const gain = live ? 1 / Math.max(0.25, peakRef.current) : 1;
        const boost = (v: number) => {
          const gated = Math.max(0, v - 0.035);
          return Math.min(1.0, Math.pow(Math.min(1, gated * gain * 1.15), 0.7));
        };
        // Frame-rate independent smoothing (time constants in seconds)
        const k = (tc: number) => 1 - Math.exp(-dt / tc);
        const dtScale = Math.min(2.0, dt * 60);
        const targetMic = boost(micLevel);
        smoothMicRef.current +=
          (targetMic - smoothMicRef.current) * k(targetMic > smoothMicRef.current ? 0.035 : 0.22);

        for (let i = 0; i < 4; i++) {
          const target = boost(avg[i]);
          audioAverageRef.current[i] +=
            (target - audioAverageRef.current[i]) *
            k(target > audioAverageRef.current[i] ? 0.04 : 0.24);
          cumulativeAudioRef.current[i] +=
            audioAverageRef.current[i] * dtScale * 0.05;
        }

        // Smoothly cross-fade shader state weights so idle <-> listen <-> speak never snaps
        const stateAlpha = Math.min(1, 0.08 * dtScale);
        smoothStateRef.current.listen += ((activeState === BloopState.listen ? 1 : 0) - smoothStateRef.current.listen) * stateAlpha;
        smoothStateRef.current.think += ((activeState === BloopState.think ? 1 : 0) - smoothStateRef.current.think) * stateAlpha;
        smoothStateRef.current.speak += ((activeState === BloopState.speak ? 1 : 0) - smoothStateRef.current.speak) * stateAlpha;

        if (stateTrackingRef.current.current !== activeState) {
          stateTrackingRef.current.current = activeState;
          stateTrackingRef.current.enteredAt = time;
        }
        const enteredAt = stateTrackingRef.current.enteredAt;

        fx.set({
          ubo: {
            time,
            micLevel: smoothMicRef.current,
            stateListen: smoothStateRef.current.listen,
            listenTimestamp: activeState === BloopState.listen ? enteredAt : 0,
            stateThink: smoothStateRef.current.think,
            thinkTimestamp: activeState === BloopState.think ? enteredAt : 0,
            stateSpeak: smoothStateRef.current.speak,
            speakTimestamp: activeState === BloopState.speak ? enteredAt : 0,
            avgMag: audioAverageRef.current,
            cumulativeAudio: cumulativeAudioRef.current,
            viewport: [
              canvasRef.current?.width || size,
              canvasRef.current?.height || size,
            ],
            watercolorStrength: gate.state.lowPower ? 0 : p.watercolorStrength,
            watercolorAnimated: p.watercolorAnimated ? 1 : 0,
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
    }

    const disposeDefer = deferUntilVisible(canvas, () => {
      mount().catch((error) => {
        logger.error("OrbBloop WebGPU init failed, using 2D fallback:", error);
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
