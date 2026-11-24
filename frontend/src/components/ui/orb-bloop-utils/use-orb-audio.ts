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

export function useOrbAudio(
  audioMode: AudioMode = "ambient",
  audioElement?: React.RefObject<HTMLAudioElement | null>,
  audioSrc?: string
): React.MutableRefObject<OrbAudioAnalyzer | null> {
  const analyzerRef = useRef<OrbAudioAnalyzer | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | MediaElementAudioSourceNode | null>(null);
  const analyserNodeRef = useRef<AnalyserNode | null>(null);

  useEffect(() => {
    if (audioMode === "ambient") {
      analyzerRef.current = null;
      return;
    }

    let isCancelled = false;
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    audioCtxRef.current = ctx;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;
    analyserNodeRef.current = analyser;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const analyzerObj: OrbAudioAnalyzer = {
      allAvg: 0,
      lowAvg: 0,
      midAvg: 0,
      highAvg: 0,
      update: () => {
        if (!analyserNodeRef.current) return;
        analyserNodeRef.current.getByteFrequencyData(dataArray);

        let total = 0;
        let low = 0;
        let mid = 0;
        let high = 0;

        const lowCut = Math.floor(bufferLength * 0.2);
        const midCut = Math.floor(bufferLength * 0.6);

        for (let i = 0; i < bufferLength; i++) {
          const val = dataArray[i];
          total += val;
          if (i < lowCut) {
            low += val;
          } else if (i < midCut) {
            mid += val;
          } else {
            high += val;
          }
        }

        analyzerObj.allAvg = total / bufferLength;
        analyzerObj.lowAvg = low / Math.max(1, lowCut);
        analyzerObj.midAvg = mid / Math.max(1, midCut - lowCut);
        analyzerObj.highAvg = high / Math.max(1, bufferLength - midCut);
      },
    };
    analyzerRef.current = analyzerObj;

    if (audioMode === "mic") {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices
          .getUserMedia({ audio: true })
          .then((stream) => {
            if (isCancelled) return;
            const source = ctx.createMediaStreamSource(stream);
            source.connect(analyser);
            sourceNodeRef.current = source;
          })
          .catch(() => {
            // User denied mic or mic unavailable, fall back to ambient
          });
      }
    } else if (audioMode === "file" && audioElement?.current) {
      try {
        const el = audioElement.current;
        const source = ctx.createMediaElementSource(el);
        source.connect(analyser);
        analyser.connect(ctx.destination);
        sourceNodeRef.current = source;
      } catch {
        // Media element might already be connected
      }
    }

    return () => {
      isCancelled = true;
      try {
        sourceNodeRef.current?.disconnect();
        analyserNodeRef.current?.disconnect();
        ctx.close();
      } catch {
        // ignore close error
      }
    };
  }, [audioMode, audioElement, audioSrc]);

  return analyzerRef;
}

export function useCorsAudioSrc(src: string): string {
  return src || "";
}
