import { animate, useMotionValue, useMotionValueEvent } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../lib/hooks.ts';

/** A slider that follows the hand freely and glides to the nearest stop when let go. */
export function StopSlider({ id, stops, value, onChange }: { id: string; stops: number[]; value: number; onChange: (index: number) => void }) {
  const reduced = useReducedMotion();
  const place = useMotionValue(value);
  const [shown, setShown] = useState(value);
  const held = useRef(false);
  const last = stops.length - 1;
  useMotionValueEvent(place, 'change', setShown);

  const glide = (index: number): void => {
    held.current = false;
    if (reduced) place.set(index);
    else animate(place, index, { type: 'spring', stiffness: 420, damping: 34 });
    if (index !== value) onChange(index);
  };
  useEffect(() => {
    if (!held.current && Math.abs(place.get() - value) > 0.01) animate(place, value, { duration: reduced ? 0 : 0.3 });
  }, [value, place, reduced]);

  return (
    <div>
      <input
        id={id}
        type="range"
        min={0}
        max={last}
        step={0.01}
        value={shown}
        className="h-8 w-full accent-fg"
        aria-valuetext={String(stops[value])}
        onChange={(event) => {
          const next = Number(event.target.value);
          held.current = true;
          place.set(next);
          const nearest = Math.round(next);
          if (nearest !== value) onChange(nearest);
        }}
        onPointerUp={() => glide(Math.round(place.get()))}
        onBlur={() => glide(Math.round(place.get()))}
        onKeyDown={(event) => {
          const to = { ArrowRight: value + 1, ArrowUp: value + 1, ArrowLeft: value - 1, ArrowDown: value - 1, Home: 0, End: last, PageUp: value + 1, PageDown: value - 1 }[event.key];
          if (to === undefined) return;
          event.preventDefault();
          glide(Math.min(last, Math.max(0, to)));
        }}
      />
      <div className="numeric flex justify-between text-sm text-quiet" aria-hidden="true">
        {stops.map((stop, i) => (
          <button key={stop} type="button" tabIndex={-1} className={`min-w-9 transition-colors ${i === value ? 'text-fg' : ''}`} onClick={() => glide(i)}>
            {stop}
          </button>
        ))}
      </div>
    </div>
  );
}
