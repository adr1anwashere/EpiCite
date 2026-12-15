"use client";

import { useEffect, useRef, useState } from "react";

interface TweenOptions {
  durationMs?: number;
  delayMs?: number;
  startFromZero?: boolean;
}

/**
 * Lightweight 60fps requestAnimationFrame number tween (cubic ease-out).
 * Respects `prefers-reduced-motion: reduce` by snapping immediately.
 */
export function useTweenedNumber(
  target: number,
  { durationMs = 380, delayMs = 0, startFromZero = false }: TweenOptions = {},
): number {
  const [display, setDisplay] = useState<number>(() =>
    startFromZero ? 0 : target,
  );
  const currentRef = useRef<number>(startFromZero ? 0 : target);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    const from = currentRef.current;

    if (prefersReduced || Math.abs(target - from) < 0.05) {
      rafId = window.requestAnimationFrame(() => {
        currentRef.current = target;
        setDisplay(target);
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    const startTime = performance.now() + Math.max(0, delayMs);

    const step = (now: number) => {
      if (now < startTime) {
        rafId = window.requestAnimationFrame(step);
        return;
      }
      const progress = Math.min(1, (now - startTime) / Math.max(1, durationMs));
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (target - from) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, durationMs, delayMs]);

  return display;
}
