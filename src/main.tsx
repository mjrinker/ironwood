import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { mergeAliasedExercises } from './lib/fixups';
import { initSync } from './lib/sync';
import { initNorth } from './lib/north';
import { recoverActive } from './store/active';
import './styles/global.css';

registerSW({ immediate: true });
initSync();
initNorth();
void mergeAliasedExercises();

// Restore the workout in progress (if any) before the first render, so a relaunch picks it up.
void recoverActive().finally(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  ),
);
