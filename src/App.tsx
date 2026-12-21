import { useEffect } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MiniWorkoutBar, RestBar, RestWatcher, TabBar } from './components/Chrome';
import { GlobalUI } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Account } from './pages/Account';
import { ApiExplorer } from './pages/ApiExplorer';
import { ApiKeys } from './pages/ApiKeys';
import { ActiveWorkout } from './pages/ActiveWorkout';
import { Calendar } from './pages/Calendar';
import { EditWorkout } from './pages/EditWorkout';
import { ExerciseDetail } from './pages/ExerciseDetail';
import { Exercises } from './pages/Exercises';
import { NorthSetup } from './pages/NorthSetup';
import { MySupplements } from './pages/MySupplements';
import { HealthSetup } from './pages/HealthSetup';
import { GymEditor, Gyms } from './pages/Gyms';
import { SharedLink } from './pages/SharedLink';
import { ImportPack } from './pages/ImportPack';
import { SplitBuilder } from './pages/SplitBuilder';
import { RandomWorkout } from './pages/RandomWorkout';
import { AiImport } from './pages/AiImport';
import { Connect } from './pages/Connect';
import { Discover, MyPacks, PackPage, PublishPack, ReportedPacks } from './pages/Discover';
import { Home } from './pages/Home';
import { WorkoutSearch } from './pages/WorkoutSearch';
import { Measurements } from './pages/Measurements';
import { Profile } from './pages/Profile';
import { RoutineEditor } from './pages/RoutineEditor';
import { SaveWorkout } from './pages/SaveWorkout';
import { Settings } from './pages/Settings';
import { Statistics } from './pages/Statistics';
import { WorkoutDetail } from './pages/WorkoutDetail';
import { WorkoutTab } from './pages/WorkoutTab';
import { useActive } from './store/active';
import { useSettings } from './store/settings';
import { useShallow } from 'zustand/react/shallow';
import { applyAppearance } from './lib/appearance';

/** Reopening into the workout happens once per launch. */
let resumed = false;

const TAB_ROUTES = ['/', '/workout', '/discover', '/profile'];

function useLook() {
  const ui = useSettings((s) => s.ui);
  useEffect(() => {
    document.documentElement.dataset.ui = ui;
  }, [ui]);
}

function useTheme() {
  const { theme, accent, accent2, bgLight, bgDark } = useSettings(
    useShallow((s) => ({ theme: s.theme, accent: s.accent, accent2: s.accent2, bgLight: s.bgLight, bgDark: s.bgDark })),
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      const bg = applyAppearance(dark, accent, accent2, dark ? bgDark : bgLight);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme, accent, accent2, bgLight, bgDark]);
}

export function App() {
  useTheme();
  useLook();
  const { pathname } = useLocation();
  const active = useActive((s) => s.workout);
  const isTab = TAB_ROUTES.includes(pathname);
  const onLog = pathname === '/log';

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // Reopening the app mid-workout goes straight back to it.
  const nav = useNavigate();
  useEffect(() => {
    // Pushed on top of Home (not replacing it), so minimising or swiping back lands there.
    if (!resumed && useActive.getState().workout && window.location.pathname === '/') {
      resumed = true;
      nav('/log');
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <ErrorBoundary resetKey={pathname}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/search" element={<WorkoutSearch />} />
        <Route path="/workout" element={<WorkoutTab />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/log" element={<ActiveWorkout />} />
        <Route path="/log/save" element={<SaveWorkout />} />
        <Route path="/workout/:id" element={<WorkoutDetail />} />
        <Route path="/workout/:id/edit" element={<EditWorkout />} />
        <Route path="/routine/new" element={<RoutineEditor />} />
        <Route path="/routine/:id" element={<RoutineEditor />} />
        <Route path="/exercises" element={<Exercises />} />
        <Route path="/exercise/:id" element={<ExerciseDetail />} />
        <Route path="/profile/stats" element={<Statistics />} />
        <Route path="/profile/calendar" element={<Calendar />} />
        <Route path="/profile/measures" element={<Measurements />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/account" element={<Account />} />
        <Route path="/account/api" element={<ApiKeys />} />
        <Route path="/account/api/explorer" element={<ApiExplorer />} />
        <Route path="/settings/health" element={<HealthSetup />} />
        <Route path="/settings/north" element={<NorthSetup />} />
        <Route path="/settings/supplements" element={<MySupplements />} />
        <Route path="/settings/gyms" element={<Gyms />} />
        <Route path="/import" element={<ImportPack />} />
        <Route path="/share/:id" element={<SharedLink />} />
        <Route path="/connect" element={<Connect />} />
        <Route path="/discover" element={<Discover />} />
        <Route path="/discover/builder" element={<SplitBuilder />} />
        <Route path="/random" element={<RandomWorkout />} />
        <Route path="/discover/ai" element={<AiImport />} />
        <Route path="/discover/publish" element={<PublishPack />} />
        <Route path="/discover/mine" element={<MyPacks />} />
        <Route path="/discover/reports" element={<ReportedPacks />} />
        <Route path="/discover/:id" element={<PackPage />} />
        <Route path="/settings/gyms/:id" element={<GymEditor />} />
        <Route path="*" element={<Home />} />
      </Routes>
      </ErrorBoundary>
      {isTab && active && <MiniWorkoutBar />}
      {isTab && <TabBar />}
      {onLog && <RestBar />}
      <RestWatcher />
      <GlobalUI />
    </>
  );
}
