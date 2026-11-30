import { useEffect, useState } from 'react';

export function useLoad<T>(load: () => Promise<T>, key: string): { data: T | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (value) => live && setData(value),
      (reason: Error) => live && setError(reason.message),
    );
    return () => {
      live = false;
    };
  }, [key, round]);
  return { data, error, reload: () => setRound((value) => value + 1) };
}
