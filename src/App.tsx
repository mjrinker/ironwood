import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { MiniWorkoutBar, RestBar, RestWatcher, TabBar } from './components/Chrome';
import { GlobalUI } from './components/ui';
import { Account } from './pages/Account';
import { ApiKeys } from './pages/ApiKeys';
import { ActiveWorkout } from './pages/ActiveWorkout';
import { Calendar } from './pages/Calendar';
import { EditWorkout } from './pages/EditWorkout';
import { ExerciseDetail } from './pages/ExerciseDetail';
import { Exercises } from './pages/Exercises';
import { HealthSetup } from './pages/HealthSetup';
import { Home } from './pages/Home';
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

const TAB_ROUTES = ['/', '/workout', '/profile'];

function useTheme() {
  const theme = useSettings((s) => s.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#17120e' : '#fdfbf9');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

export function App() {
  useTheme();
  const { pathname } = useLocation();
  const active = useActive((s) => s.workout);
  const isTab = TAB_ROUTES.includes(pathname);
  const onLog = pathname === '/log';

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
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
        <Route path="/settings/health" element={<HealthSetup />} />
        <Route path="*" element={<Home />} />
      </Routes>
      {isTab && active && <MiniWorkoutBar />}
      {isTab && <TabBar />}
      {onLog && <RestBar />}
      <RestWatcher />
      <GlobalUI />
    </>
  );
}
