import React, { useEffect, useMemo, useRef, useState } from 'react';

const ROWS = 8;
const COLS = 20;
const CELL = 12;
const GAP = 1;
const CANVAS_W = COLS * CELL + (COLS + 1) * GAP;
const CANVAS_H = ROWS * CELL + (ROWS + 1) * GAP;

const COLOR_BG = '#1f2426';
const COLOR_OFF = '#2a3033';
const COLOR_PLAYHEAD_REST = '#3b4448';
const COLOR_CYAN = '#00d0e6';
const COLOR_MAGENTA = '#e649b8';
const COLOR_AMBER = '#f0a500';
const COLOR_AMBER_DIM = '#b88212';
const COLOR_AMBER_SUB = '#996d14';

function noteToHeight(note: string | null): number {
  if (!note || note === 'null') return 0;
  // Support single notes ('C4') or space-separated chord triads ('C3 Eb3 G3')
  const firstToken = note.trim().split(/[\s,]+/)[0];
  const match = firstToken?.match(/([A-Ga-g])([#b]?)(-?\d+)/);
  if (!match) return 3;
  const letterMap: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const base = letterMap[match[1].toLowerCase()] ?? 0;
  const acc = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const octave = parseInt(match[3], 10);
  const midi = (octave + 1) * 12 + base + acc;
  return Math.max(2, Math.min(7, Math.round(((midi - 24) / 60) * 5) + 2));
}

export interface PixelGridCanvasProps {
  active: boolean;
  padId: number;
  sequence?: (string | null)[];
  currentStep: number;
  isTriggered: boolean;
  isLoading?: boolean;
}

export const PixelGridCanvas: React.FC<PixelGridCanvasProps> = React.memo(
  ({ active, padId, sequence, currentStep, isTriggered, isLoading }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [idleFrame, setIdleFrame] = useState(0);
    const [reducedMotion, setReducedMotion] = useState(false);

    useEffect(() => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      setReducedMotion(mq.matches);
      const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
      mq.addEventListener?.('change', handler);
      return () => mq.removeEventListener?.('change', handler);
    }, []);

    // Only animate idle frame when loading or without sequence
    useEffect(() => {
      if (!isLoading && (!active || sequence)) return;
      if (reducedMotion) return;
      let req: number;
      let lastTime = performance.now();
      const animate = (time: number) => {
        if (time - lastTime > 100) {
          setIdleFrame((f) => f + 1);
          lastTime = time;
        }
        req = requestAnimationFrame(animate);
      };
      req = requestAnimationFrame(animate);
      return () => cancelAnimationFrame(req);
    }, [active, isLoading, sequence, reducedMotion]);

    const stepHeights = useMemo(() => {
      if (!sequence) return null;
      return Array.from({ length: 16 }, (_, i) => noteToHeight(sequence[i] ?? null));
    }, [sequence]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = COLOR_BG;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      for (let r = 0; r < ROWS; r++) {
        const y = GAP + r * (CELL + GAP);
        const distFromBottom = ROWS - 1 - r;

        for (let c = 0; c < COLS; c++) {
          const x = GAP + c * (CELL + GAP);
          let color = COLOR_OFF;

          if (isLoading || (!sequence && active)) {
            const t = reducedMotion ? 0 : idleFrame;
            const dist = Math.abs(r - 4) + Math.abs(c - 10);
            const v = (dist - t + 20) % 8;
            if (v === 0) color = COLOR_CYAN;
            else if (v === 1 || v === 2) color = COLOR_MAGENTA;
            else if (v === 3 || v === 4) color = COLOR_AMBER;
          } else if (stepHeights) {
            const stepIdx = c - 2;
            const isStepCol = stepIdx >= 0 && stepIdx < 16;

            if (!isStepCol) {
              if (active && isTriggered && !reducedMotion && r >= 2 && r <= 5) {
                color = COLOR_CYAN;
              } else if (active && currentStep >= 0 && r === 7) {
                color = COLOR_MAGENTA;
              }
            } else {
              const noteHeight = stepHeights[stepIdx];
              const isPlayhead = active && currentStep === stepIdx;
              const isRecentTrail =
                active && currentStep >= 0 && (currentStep - stepIdx + 16) % 16 === 1;

              if (!active) {
                if (noteHeight > 0 && distFromBottom < noteHeight) {
                  color = distFromBottom >= noteHeight - 2 ? COLOR_MAGENTA : COLOR_AMBER;
                } else {
                  const baseH = Math.sin(padId * 12.98 + Math.floor(c / 2) * 7.23) > 0.2 ? 2 : 1;
                  if (distFromBottom < baseH) color = COLOR_AMBER_DIM;
                }
              } else if (isPlayhead) {
                if (noteHeight > 0) {
                  const boostHeight = reducedMotion ? noteHeight : Math.min(8, noteHeight + 1);
                  if (distFromBottom < boostHeight) color = COLOR_CYAN;
                } else if (distFromBottom === 0 || distFromBottom === 7) {
                  color = COLOR_CYAN;
                } else {
                  color = COLOR_PLAYHEAD_REST;
                }
              } else if (noteHeight > 0 && distFromBottom < noteHeight) {
                if (isRecentTrail && !reducedMotion && distFromBottom === noteHeight - 1) {
                  color = COLOR_CYAN;
                } else if (distFromBottom >= noteHeight - 2) {
                  color = COLOR_MAGENTA;
                } else {
                  color = COLOR_AMBER;
                }
              } else if (isTriggered && !reducedMotion && distFromBottom === 0) {
                color = COLOR_AMBER_SUB;
              }
            }
          }

          ctx.fillStyle = color;
          ctx.fillRect(x, y, CELL, CELL);
        }
      }
    }, [active, padId, sequence, stepHeights, currentStep, isTriggered, isLoading, idleFrame, reducedMotion]);

    return (
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        aria-hidden="true"
        className="w-full aspect-[261/105] block bg-[#1f2426]"
      />
    );
  }
);

PixelGridCanvas.displayName = 'PixelGridCanvas';
