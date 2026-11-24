export enum BloopPaletteName {
  blue = "blue",
  amber = "amber",
  emerald = "emerald",
  purple = "purple",
  rose = "rose",
  cyber = "cyber",
}

export interface BloopPaletteColors {
  main: [number, number, number];
  low: [number, number, number];
  mid: [number, number, number];
  high: [number, number, number];
}

export const BLOOP_PALETTES: Record<BloopPaletteName, BloopPaletteColors> = {
  [BloopPaletteName.blue]: {
    main: [0.1, 0.5, 1.0],
    low: [0.1, 0.2, 0.8],
    mid: [0.2, 0.4, 0.9],
    high: [0.5, 0.8, 1.0],
  },
  [BloopPaletteName.amber]: {
    main: [0.95, 0.6, 0.1],
    low: [0.75, 0.25, 0.05],
    mid: [0.9, 0.45, 0.08],
    high: [1.0, 0.85, 0.35],
  },
  [BloopPaletteName.emerald]: {
    main: [0.1, 0.8, 0.4],
    low: [0.05, 0.35, 0.15],
    mid: [0.1, 0.6, 0.25],
    high: [0.4, 0.95, 0.55],
  },
  [BloopPaletteName.purple]: {
    main: [0.65, 0.25, 0.95],
    low: [0.35, 0.1, 0.55],
    mid: [0.5, 0.15, 0.8],
    high: [0.85, 0.5, 1.0],
  },
  [BloopPaletteName.rose]: {
    main: [0.95, 0.25, 0.45],
    low: [0.6, 0.1, 0.25],
    mid: [0.8, 0.15, 0.35],
    high: [1.0, 0.55, 0.7],
  },
  [BloopPaletteName.cyber]: {
    main: [0.0, 0.9, 0.85],
    low: [0.05, 0.2, 0.5],
    mid: [0.0, 0.6, 0.7],
    high: [0.6, 1.0, 0.95],
  },
};
