"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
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
  audioSrc?: string,
  micStream?: MediaStream | null
): React.MutableRefObject<OrbAudioAnalyzer | null> {
  // Two independent analysers: YOUR mic (listening) and the AGENT's audio (speaking).
  // The returned ref always points at the one matching the current mode.
  const micAnalyzerRef = useRef<OrbAudioAnalyzer | null>(null);
  const fileAnalyzerRef = useRef<OrbAudioAnalyzer | null>(null);
  const modeRef = useRef<AudioMode>(audioMode);
  const outRef = useRef<OrbAudioAnalyzer | null>(null);

  useLayoutEffect(() => {
    modeRef.current = audioMode;
  }, [audioMode]);

  useLayoutEffect(() => {
    Object.defineProperty(outRef, "current", {
      get: () =>
        modeRef.current === "mic"
          ? micAnalyzerRef.current
          : modeRef.current === "file"
            ? fileAnalyzerRef.current
            : null,
      set: () => {},
      configurable: true,
    });
  }, []);

  // Mic: opened when first needed, kept alive across listening/speaking/thinking flips
  // (re-requesting getUserMedia on every state change made the orb deaf to the user).
  const micWantedRef = useRef(false);
  const micResourcesRef = useRef<{
    stream: MediaStream;
    source: MediaStreamAudioSourceNode;
    analyser: AnalyserNode;
    owned: boolean;
  } | null>(null);
  const micOpeningRef = useRef(false);
  const micCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (audioMode === "mic") {
      micWantedRef.current = true;
      if (micCloseTimer.current) {
        clearTimeout(micCloseTimer.current);
        micCloseTimer.current = null;
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      if (!micResourcesRef.current && !micOpeningRef.current) {
        const attach = (stream: MediaStream, owned: boolean) => {
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = 0.3;
          const source = ctx.createMediaStreamSource(stream);
          source.connect(analyser);
          micResourcesRef.current = { stream, source, analyser, owned };
          micAnalyzerRef.current = createAnalyzerObject(analyser);
          if (ctx.state === "suspended") ctx.resume().catch(() => {});
        };
        if (micStream) {
          // Reuse the live call's mic track: no second getUserMedia, always the real input
          attach(micStream, false);
        } else if (navigator.mediaDevices?.getUserMedia) {
          micOpeningRef.current = true;
          navigator.mediaDevices
            .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
            .then((stream) => {
              micOpeningRef.current = false;
              if (!micWantedRef.current) {
                stream.getTracks().forEach((t) => t.stop());
                return;
              }
              attach(stream, true);
            })
            .catch(() => {
              micOpeningRef.current = false;
            });
        }
      }
    } else if (micResourcesRef.current || micOpeningRef.current) {
      // Release the mic after a grace period of not needing it
      if (micCloseTimer.current) clearTimeout(micCloseTimer.current);
      micCloseTimer.current = setTimeout(() => {
        micWantedRef.current = false;
        const r = micResourcesRef.current;
        if (r) {
          try {
            r.source.disconnect();
            if (r.owned) r.stream.getTracks().forEach((t) => t.stop());
          } catch {}
        }
        micResourcesRef.current = null;
        micAnalyzerRef.current = null;
      }, 4000);
    }
  }, [audioMode, micStream]);

  useEffect(() => {
    return () => {
      micWantedRef.current = false;
      if (micCloseTimer.current) clearTimeout(micCloseTimer.current);
      const r = micResourcesRef.current;
      if (r) {
        try {
          r.source.disconnect();
          if (r.owned) r.stream.getTracks().forEach((t) => t.stop());
        } catch {}
      }
      micResourcesRef.current = null;
      micAnalyzerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (audioMode !== "file" || !audioElement?.current) return;
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const el = audioElement.current;
    try {
      let binding = mediaElementBindings.get(el);
      if (!binding) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.45;
        const source = ctx.createMediaElementSource(el);
        source.connect(analyser);
        analyser.connect(ctx.destination);
        binding = { ctx, source, analyser };
        mediaElementBindings.set(el, binding);
      }
      fileAnalyzerRef.current = createAnalyzerObject(binding.analyser);
    } catch {
      fileAnalyzerRef.current = null;
    }
  }, [audioMode, audioElement, audioSrc]);

  return outRef;
}

export function useCorsAudioSrc(src: string): string {
  return src || "";
}
