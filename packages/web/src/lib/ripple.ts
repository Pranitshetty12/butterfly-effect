import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useReducedMotion } from './hooks.ts';

/**
 * The ripple's clock. It lives outside React so that sixty updates a second
 * reach the map and the scrubber without re-rendering the page around them.
 */
export class Ripple {
  #progress = 1;
  #playing = false;
  #frame = 0;
  readonly #listeners = new Set<() => void>();
  readonly #duration: number;
  reduced = false;

  constructor(duration: number) {
    this.#duration = duration;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  progress = (): number => this.#progress;
  playing = (): boolean => this.#playing;

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }

  seek(value: number): void {
    this.pause();
    this.#progress = Math.min(1, Math.max(0, value));
    this.#emit();
  }

  pause(): void {
    cancelAnimationFrame(this.#frame);
    this.#playing = false;
    this.#emit();
  }

  play(): void {
    if (this.reduced) return this.seek(1);
    cancelAnimationFrame(this.#frame);
    if (this.#progress >= 1) this.#progress = 0;
    this.#playing = true;
    let last = performance.now();
    const step = (now: number): void => {
      this.#progress = Math.min(1, this.#progress + Math.min(60, Math.max(0, now - last)) / this.#duration);
      last = now;
      if (this.#progress >= 1) this.#playing = false;
      else this.#frame = requestAnimationFrame(step);
      this.#emit();
    };
    this.#frame = requestAnimationFrame(step);
    this.#emit();
  }
}

/** Starts from still water whenever `key` changes. */
export function useRipple(duration: number, key: unknown): Ripple {
  const reduced = useReducedMotion();
  const ref = useRef<Ripple>(null);
  ref.current ??= new Ripple(duration);
  const ripple = ref.current;
  useEffect(() => {
    ripple.reduced = reduced;
    ripple.seek(reduced ? 1 : 0);
    if (!reduced) ripple.play();
    return () => ripple.pause();
  }, [ripple, reduced, key]);
  return ripple;
}

export function useProgress(ripple: Ripple): number {
  return useSyncExternalStore(ripple.subscribe, ripple.progress);
}

export function usePlaying(ripple: Ripple): boolean {
  return useSyncExternalStore(ripple.subscribe, ripple.playing);
}
