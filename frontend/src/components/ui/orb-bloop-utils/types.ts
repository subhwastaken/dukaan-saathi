export enum BloopState {
  idle = "idle",
  listen = "listen",
  think = "think",
  speak = "speak",
}

export type AudioMode = "ambient" | "mic" | "file";

export interface OrbBloopProps {
  audioMode?: AudioMode;
  audioElement?: React.RefObject<HTMLAudioElement | null>;
  audioSrc?: string;
  micStream?: MediaStream | null;
  state?: BloopState;
  bloopColorMain?: [number, number, number];
  bloopColorLow?: [number, number, number];
  bloopColorMid?: [number, number, number];
  bloopColorHigh?: [number, number, number];
  size?: number;
  watercolorStrength?: number;
  watercolorAnimated?: boolean;
  className?: string;
  style?: React.CSSProperties;
}
