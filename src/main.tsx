import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { mergeAliasedExercises } from './lib/fixups';
import { initSync } from './lib/sync';
import { initNorth } from './lib/north';
import { recoverActive } from './store/active';
import { useSettings } from './store/settings';
import { db } from './db';
import { NEW_LOOK_SINCE } from './lib/look';
import './styles/global.css';
import './styles/look-new.css';
import '@fontsource-variable/manrope/wght.css';

registerSW({ immediate: true });
initSync();
initNorth();
void mergeAliasedExercises();

// The look, before anything draws. Settings load from localStorage synchronously; with none
// saved here but workouts from before the new look, this is someone who had the app: classic.
const settingsSaved = localStorage.getItem('ironwood-settings') != null;
const look = settingsSaved ? Promise.resolve() : classicIfOlder();
async function classicIfOlder() {
  try {
    if ((await db.workouts.where('start').below(NEW_LOOK_SINCE).count()) > 0) useSettings.getState().set({ ui: 'classic', classicAllowed: true });
  } catch {
    // No database yet: a new install.
  }
}

// Restore the workout in progress (if any) before the first render, so a relaunch picks it up.
void Promise.all([recoverActive(), look])
  .finally(() => {
    document.documentElement.dataset.ui = useSettings.getState().ui;
  })
  .finally(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </StrictMode>,
    ),
  );
