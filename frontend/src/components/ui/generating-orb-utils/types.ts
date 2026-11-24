import * as React from "react";

export interface GeneratingOrbProps {
  renderer?: "css" | "canvas";
  size?: number;
  depth?: number;
  speed?: number;
  duration?: number;
  stagger?: number;
  pop?: number;
  restOpacity?: number;
  textSize?: number;
  tracking?: number;
  text?: string;
  showText?: boolean;
  highlightColor?: string;
  haloColor?: string;
  coreColor?: string;
  haloColorAlt?: string;
  coreColorAlt?: string;
  textColor?: string;
  playback?: "play" | "pause";
  className?: string;
  style?: React.CSSProperties;
}
