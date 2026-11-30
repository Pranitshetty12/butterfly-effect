import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

function subscribe(query: string) {
  return (notify: () => void): (() => void) => {
    const media = matchMedia(query);
    media.addEventListener('change', notify);
    return () => media.removeEventListener('change', notify);
  };
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(subscribe(query), () => matchMedia(query).matches);
}

export function useReducedMotion(): boolean {
  return useMedia('(prefers-reduced-motion: reduce)');
}

/** Runs the ripple from 0 to 1. With reduced motion it is simply finished. */
export function useRipple(duration = 2600, key: unknown = null) {
  const reduced = useReducedMotion();
  const [progress, setProgress] = useState(reduced ? 1 : 0);
  const [playing, setPlaying] = useState(!reduced);
  const frame = useRef(0);
  const value = useRef(progress);
  value.current = progress;

  useEffect(() => {
    if (reduced) {
      setProgress(1);
      setPlaying(false);
      return;
    }
    setProgress(0);
    setPlaying(true);
  }, [reduced, key]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let current = value.current >= 1 ? 0 : value.current;
    const step = (now: number): void => {
      current = Math.min(1, current + Math.min(60, now - last) / duration);
      last = now;
      setProgress(current);
      if (current < 1) frame.current = requestAnimationFrame(step);
      else setPlaying(false);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [playing, duration, key]);

  return {
    progress,
    playing,
    play: () => (reduced ? setProgress(1) : setPlaying(true)),
    pause: () => setPlaying(false),
    seek: (next: number) => {
      setPlaying(false);
      setProgress(next);
    },
  };
}

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title}, Butterfly Effect`;
  }, [title]);
}
