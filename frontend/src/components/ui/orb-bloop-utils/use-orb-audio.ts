"use client";

import { useEffect, useRef } from "react";
import type { AudioMode } from "./types";

export interface OrbAudioAnalyzer {
  update: () => void;
  allAvg: number;
  lowAvg: number;
  midAvg: number;
  highAvg: number;
}

// Each HTMLAudioElement can only be bound to ONE MediaElementAudioSourceNode for its lifetime.
// Cache the shared AudioContext + source node per audio element so switching mic <-> file never breaks playback.
const mediaElementBindings = new WeakMap<
  HTMLAudioElement,
  { ctx: AudioContext; source: MediaElementAudioSourceNode; analyser: AnalyserNode }
>();

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new AudioContextClass();
  }
  return sharedAudioCtx;
}

function createAnalyzerObject(analyser: AnalyserNode): OrbAudioAnalyzer {
  const bufferLength = analyser.frequencyBinCount;
  const freqData = new Uint8Array(bufferLength);
  const timeData = new Uint8Array(bufferLength);

  const analyzerObj: OrbAudioAnalyzer = {
    allAvg: 0,
    lowAvg: 0,
    midAvg: 0,
    highAvg: 0,
    update: () => {
      analyser.getByteFrequencyData(freqData);
      analyser.getByteTimeDomainData(timeData);

      // Compute RMS amplitude from waveform for immediate speech reactivity
      let sumSq = 0;
      for (let i = 0; i < bufferLength; i++) {
        const centered = (timeData[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / bufferLength);
      const rmsScaled = Math.min(255, rms * 680);

      // Speech energy sits mainly in the lower 50% of FFT bins
      const lowCut = Math.max(1, Math.floor(bufferLength * 0.14));
      const midCut = Math.max(lowCut + 1, Math.floor(bufferLength * 0.45));
      const highCut = Math.max(midCut + 1, Math.floor(bufferLength * 0.8));

      let low = 0;
      let mid = 0;
      let high = 0;

      for (let i = 0; i < highCut; i++) {
        const val = freqData[i];
        if (i < lowCut) low += val;
        else if (i < midCut) mid += val;
        else high += val;
      }

      const lowAvg = Math.min(255, (low / lowCut) * 1.4);
      const midAvg = Math.min(255, (mid / (midCut - lowCut)) * 1.7);
      const highAvg = Math.min(255, (high / (highCut - midCut)) * 1.8);
      const freqAvg = lowAvg * 0.35 + midAvg * 0.45 + highAvg * 0.2;

      analyzerObj.allAvg = Math.min(255, Math.max(rmsScaled, freqAvg));
      analyzerObj.lowAvg = lowAvg;
      analyzerObj.midAvg = midAvg;
      analyzerObj.highAvg = highAvg;
    },
  };
  return analyzerObj;
}

export function useOrbAudio(
  audioMode: AudioMode = "ambient",
  audioElement?: React.RefObject<HTMLAudioElement | null>,
  audioSrc?: string
): React.MutableRefObject<OrbAudioAnalyzer | null> {
  const analyzerRef = useRef<OrbAudioAnalyzer | null>(null);

  useEffect(() => {
    if (audioMode === "ambient") {
      analyzerRef.current = null;
      return;
    }

    const ctx = getSharedAudioContext();
    if (!ctx) return;

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    let isCancelled = false;
    let micStream: MediaStream | null = null;
    let micSource: MediaStreamAudioSourceNode | null = null;
    let micAnalyser: AnalyserNode | null = null;

    if (audioMode === "mic") {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      micAnalyser = analyser;
      analyzerRef.current = createAnalyzerObject(analyser);

      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          })
          .then((stream) => {
            if (isCancelled) {
              stream.getTracks().forEach((t) => t.stop());
              return;
            }
            if (ctx.state === "suspended") {
              ctx.resume().catch(() => {});
            }
            micStream = stream;
            const source = ctx.createMediaStreamSource(stream);
            source.connect(analyser);
            micSource = source;
          })
          .catch(() => {
            // Mic permission denied or unavailable; clear analyzer so orb falls back cleanly
            if (!isCancelled) analyzerRef.current = null;
          });
      }
    } else if (audioMode === "file" && audioElement?.current) {
      const el = audioElement.current;
      try {
        let binding = mediaElementBindings.get(el);
        if (!binding) {
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.72;
          const source = ctx.createMediaElementSource(el);
          source.connect(analyser);
          analyser.connect(ctx.destination);
          binding = { ctx, source, analyser };
          mediaElementBindings.set(el, binding);
        }
        if (binding.ctx.state === "suspended") {
          binding.ctx.resume().catch(() => {});
        }
        analyzerRef.current = createAnalyzerObject(binding.analyser);
      } catch {
        analyzerRef.current = null;
      }
    }

    return () => {
      isCancelled = true;
      try {
        micSource?.disconnect();
        micAnalyser?.disconnect();
        micStream?.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore cleanup error
      }
    };
  }, [audioMode, audioElement, audioSrc]);

  return analyzerRef;
}

export function useCorsAudioSrc(src: string): string {
  return src || "";
}
