import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { usePalette } from './Palette.tsx';

export function toggleTheme(): void {
  const root = document.documentElement;
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = next;
  try {
    localStorage.setItem('theme', next);
  } catch {
    // Private windows may refuse storage. The choice then lasts for this page.
  }
}

export function Logo() {
  return (
    <svg viewBox="-16 -16 32 32" className="size-6" aria-hidden="true" fill="none" stroke="currentColor">
      <circle r="14.5" strokeWidth="1" opacity="0.6" />
      <circle r="9.5" strokeWidth="1.4" opacity="0.8" />
      <circle r="4.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function Shell() {
  const palette = usePalette();
  const { pathname } = useLocation();
  const wide = pathname.startsWith('/r/');
  const link = ({ isActive }: { isActive: boolean }): string => `border-b-2 py-0.5 text-fg no-underline ${isActive ? 'border-fg' : 'border-transparent hover:border-contour'}`;
  return (
    <div className={wide ? 'flex min-h-dvh flex-col lg:h-dvh' : 'flex min-h-dvh flex-col'}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-fg focus:p-2 focus:text-ink">
        Skip to content
      </a>
      <header className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-contour px-4 py-2 sm:px-6">
        <Link to="/" className="mr-auto flex items-center gap-2 font-chart text-lg font-medium text-fg no-underline">
          <Logo />
          Butterfly Effect
        </Link>
        <nav aria-label="Main" className="flex items-center gap-5">
          <NavLink to="/changes" className={link}>
            Changes
          </NavLink>
          <NavLink to="/evaluation" className={link}>
            Evaluation
          </NavLink>
          <button className="btn px-2.5 py-0.5 text-sm" onClick={palette.open}>
            Search <kbd className="ml-1.5 hidden text-quiet sm:inline">Ctrl K</kbd>
          </button>
          <button className="btn px-2 py-0.5" onClick={toggleTheme} aria-label="Switch between dark and light">
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
              <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M8 1.8a6.2 6.2 0 0 1 0 12.4z" fill="currentColor" />
            </svg>
          </button>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
        <ErrorBoundary key={wide ? pathname.split('/').slice(0, 3).join('/') : pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
