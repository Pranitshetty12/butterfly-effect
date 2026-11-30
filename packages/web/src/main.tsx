import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Outlet, Route, Routes } from 'react-router';
import { PaletteProvider } from './components/Palette.tsx';
import { Shell } from './components/Shell.tsx';
import { BenchPage } from './pages/BenchPage.tsx';
import { ChangesPage } from './pages/ChangesPage.tsx';
import { CodePage } from './pages/CodePage.tsx';
import { EvaluationPage } from './pages/EvaluationPage.tsx';
import { FindingsPage } from './pages/FindingsPage.tsx';
import { ImpactPage } from './pages/ImpactPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { ProofPage } from './pages/ProofPage.tsx';
import { ReportPage } from './pages/ReportPage.tsx';
import { TestsPage } from './pages/TestsPage.tsx';
import './styles.css';

function Missing() {
  return (
    <div className="mx-auto max-w-prose p-8">
      <h1 className="text-3xl">There is nothing at this address</h1>
      <p className="mt-2">
        <Link to="/">Go to the start</Link> or <Link to="/changes">look at the changes</Link>.
      </p>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <PaletteProvider>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<LandingPage />} />
            <Route path="changes" element={<ChangesPage />} />
            <Route path="evaluation" element={<EvaluationPage />} />
            <Route path="bench" element={<BenchPage />} />
            <Route path="r/:id" element={<ReportPage />}>
              <Route index element={<FindingsPage />} />
              <Route path="map" element={<ImpactPage />} />
              <Route path="proof" element={<ProofPage />} />
              <Route path="code" element={<CodePage />} />
              <Route path="tests" element={<TestsPage />} />
            </Route>
            <Route path="*" element={<Missing />} />
          </Route>
        </Routes>
      </PaletteProvider>
      <Outlet />
    </BrowserRouter>
  </StrictMode>,
);
