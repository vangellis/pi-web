"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

const BAR_COUNT = 28;

export interface DictationWaveHandle {
  pushLevel(level: number): void;
}

export const DictationWave = forwardRef<DictationWaveHandle, { active: boolean }>(
  function DictationWave({ active }, ref) {
    const levelsRef = useRef<number[]>(Array(BAR_COUNT).fill(0));
    const latestRef = useRef(0);
    const barsRef = useRef<Array<HTMLSpanElement | null>>([]);

    useImperativeHandle(ref, () => ({
      pushLevel(level) {
        latestRef.current = Math.max(0, Math.min(1, level));
      },
    }), []);

    useEffect(() => {
      if (typeof requestAnimationFrame === "undefined") return;
      const levels = levelsRef.current;
      let raf = 0;
      let last = 0;
      const render = (now: number) => {
        if (active) {
          if (now - last >= 33) {
            last = now;
            levels.shift();
            levels.push(latestRef.current);
            latestRef.current *= 0.55;
          }
        } else {
          levels.fill(0);
          latestRef.current = 0;
        }
        for (let index = 0; index < BAR_COUNT; index++) {
          const bar = barsRef.current[index];
          if (!bar) continue;
          const amp = active ? levels[index] : 0;
          bar.style.height = `${3 + Math.round(amp * 25)}px`;
        }
        if (active) raf = requestAnimationFrame(render);
      };
      raf = requestAnimationFrame(render);
      return () => cancelAnimationFrame(raf);
    }, [active]);

    return (
      <span className="dictation-wave" aria-hidden="true">
        {Array.from({ length: BAR_COUNT }, (_, index) => (
          <span
            key={index}
            ref={(node) => {
              barsRef.current[index] = node;
            }}
            className="dictation-wave-bar"
          />
        ))}
      </span>
    );
  },
);
