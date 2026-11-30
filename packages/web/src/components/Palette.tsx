import { createContext, use, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../lib/api.ts';
import type { Summary } from '../lib/api.ts';
import { toggleTheme } from './Shell.tsx';

export interface Command {
  id: string;
  name: string;
  hint: string;
  run: () => void;
}

const Context = createContext<{ open: () => void; provide: (key: string, commands: Command[]) => () => void }>({ open: () => {}, provide: () => () => {} });
export const usePalette = () => use(Context);

/** Lets a page add its own commands while it is open. */
export function useCommands(key: string, commands: Command[]): void {
  const { provide } = usePalette();
  useEffect(() => provide(key, commands), [provide, key, commands]);
}

export function PaletteProvider({ children }: { children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [extra, setExtra] = useState<Record<string, Command[]>>({});
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [shown, setShown] = useState(false);
  const navigate = useNavigate();
  const reports = useApi<{ reports: Summary[] }>(shown ? '/api/reports' : null);

  const api = useMemo(
    () => ({
      open: () => {
        setQuery('');
        setActive(0);
        setShown(true);
        dialog.current?.showModal();
      },
      provide: (key: string, commands: Command[]) => {
        setExtra((all) => ({ ...all, [key]: commands }));
        return () => setExtra(({ [key]: _gone, ...rest }) => rest);
      },
    }),
    [],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else api.open();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [api]);

  const commands: Command[] = [
    ...Object.values(extra).flat(),
    { id: 'home', name: 'Go to the start', hint: 'Page', run: () => void navigate('/') },
    { id: 'changes', name: 'Go to changes', hint: 'Page', run: () => void navigate('/changes') },
    { id: 'evaluation', name: 'Go to evaluation', hint: 'Page', run: () => void navigate('/evaluation') },
    ...(reports.data?.reports ?? []).map((report) => ({ id: `r:${report.id}`, name: `Open ${report.title}`, hint: report.origin === 'live' ? 'Live result' : 'Recorded result', run: () => void navigate(`/r/${report.id}`) })),
    { id: 'theme', name: 'Switch between dark and light', hint: 'Setting', run: toggleTheme },
  ];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = commands.filter((command) => words.every((word) => `${command.name} ${command.hint}`.toLowerCase().includes(word))).slice(0, 12);
  const pick = (command: Command | undefined): void => {
    if (!command) return;
    dialog.current?.close();
    command.run();
  };

  return (
    <Context value={api}>
      {children}
      <dialog
        ref={dialog}
        aria-label="Command palette"
        className="paper m-auto mt-[12dvh] w-[min(38rem,92vw)] p-0 text-fg backdrop:bg-black/50"
        onClose={() => setShown(false)}
        onClick={(event) => event.target === dialog.current && dialog.current?.close()}
      >
        <input
          autoFocus
          className="w-full border-b border-contour bg-transparent px-4 py-3 text-lg outline-none"
          placeholder="Find a part, a page or a result"
          aria-label="Search commands"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={found[active] ? `cmd-${active}` : undefined}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') setActive((n) => Math.min(found.length - 1, n + 1));
            else if (event.key === 'ArrowUp') setActive((n) => Math.max(0, n - 1));
            else if (event.key === 'Enter') pick(found[active]);
            else return;
            event.preventDefault();
          }}
        />
        <ul id="palette-list" role="listbox" aria-label="Commands" className="max-h-[50dvh] overflow-auto py-1">
          {found.map((command, i) => (
            <li
              key={command.id}
              id={`cmd-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer justify-between gap-4 px-4 py-1.5 ${i === active ? 'bg-fg text-ink' : ''}`}
              onMouseMove={() => setActive(i)}
              onClick={() => pick(command)}
            >
              <span className="truncate">{command.name}</span>
              <span className={`shrink-0 text-sm ${i === active ? '' : 'text-quiet'}`}>{command.hint}</span>
            </li>
          ))}
          {found.length === 0 && <li className="px-4 py-3 text-quiet">Nothing matches “{query}”.</li>}
        </ul>
      </dialog>
    </Context>
  );
}
