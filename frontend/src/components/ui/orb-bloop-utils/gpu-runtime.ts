/**
 * GPU Runtime helpers for OrbBloop WebGPU lifecycle.
 */
export interface GpuGateState {
  lowPower: boolean;
  paused: boolean;
}

export interface GpuGate {
  state: GpuGateState;
  frameMs: number;
  dispose: () => void;
}

export function attachGpuGate(canvas: HTMLCanvasElement): GpuGate {
  const isMobile =
    typeof navigator !== "undefined" &&
    /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const lowPower = isMobile || (typeof window !== "undefined" && window.devicePixelRatio < 1.5);
  const state: GpuGateState = {
    lowPower,
    paused: false,
  };

  const handleVisibility = () => {
    state.paused = document.hidden;
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility);
  }

  return {
    state,
    frameMs: lowPower ? 33 : 16, // 30fps on low power, 60fps standard
    dispose: () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    },
  };
}

export function deferUntilVisible(
  element: HTMLElement,
  onVisible: () => void
): () => void {
  if (typeof window === "undefined" || !("IntersectionObserver" in window)) {
    onVisible();
    return () => {};
  }

  let called = false;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && !called) {
          called = true;
          observer.disconnect();
          onVisible();
          break;
        }
      }
    },
    { threshold: 0.05 }
  );

  observer.observe(element);
  return () => {
    observer.disconnect();
  };
}
