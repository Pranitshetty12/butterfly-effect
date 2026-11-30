import { useEffect, useSyncExternalStore } from 'react';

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

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title}, Butterfly Effect`;
  }, [title]);
}
