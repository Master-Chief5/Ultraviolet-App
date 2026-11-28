import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Backdrop, currentScene, SCENES, type SceneId } from '@/scene';
import { useHydrated, useSettings, requestPersistentStorage } from '@/store';
import { useReducedMotionPref } from '@/hooks/useMotionPref';
import { Loader, Toaster, pageTransition } from '@/ui';
import { initPwa } from '@/pwa';
import { initNotifications } from '@/notifications';
import { initSync } from '@/sync';
import { useChromeStore } from './chrome';
import { ErrorBoundary } from './ErrorBoundary';
import { ROUTES } from './routes';
import { TabBar } from './TabBar';
import './shell.css';

const TodayPage = lazy(() => import('@/features/today/TodayPage'));
const WelcomePage = lazy(() => import('@/features/onboarding/WelcomePage'));
const BiblePage = lazy(() => import('@/features/reader/BiblePage'));
const ReaderPage = lazy(() => import('@/features/reader/ReaderPage'));
const SavedPage = lazy(() => import('@/features/reader/SavedPage'));
const SearchPage = lazy(() => import('@/features/search/SearchPage'));
const JournalPage = lazy(() => import('@/features/journal/JournalPage'));
const ComposePage = lazy(() => import('@/features/journal/ComposePage'));
const EntryPage = lazy(() => import('@/features/journal/EntryPage'));
const ProgressPage = lazy(() => import('@/features/progress/ProgressPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));
const AppAuthPage = lazy(() => import('@/features/account/AppAuthPage'));

/** The scene to show: the user's pick, or one that follows the time of day. */
function useScene(): SceneId {
  const pref = useSettings((s) => s.scene);
  const [auto, setAuto] = useState<SceneId>(() => currentScene());
  useEffect(() => {
    if (pref !== 'auto') return;
    const update = () => setAuto(currentScene());
    update();
    const timer = window.setInterval(update, 5 * 60_000);
    const onVisible = () => document.visibilityState === 'visible' && update();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pref]);
  return pref === 'auto' ? auto : pref;
}

/** Push reader typography + motion preferences into CSS variables / attributes. */
function useDocumentPrefs(reduced: boolean, scene: SceneId): void {
  const scale = useSettings((s) => s.readerScale);
  const leading = useSettings((s) => s.readerLeading);
  const font = useSettings((s) => s.readerFont);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--reader-scale', String(scale));
    root.style.setProperty('--reader-leading', String(leading));
    root.style.setProperty('--reader-font', font === 'sans' ? 'var(--font-ui)' : 'var(--font-read)');
  }, [scale, leading, font]);
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = reduced ? 'reduced' : 'full';
  }, [reduced]);
  useEffect(() => {
    document.documentElement.dataset.scene = scene;
    const theme = SCENES.find((s) => s.id === scene)?.themeColor;
    if (theme) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme);
  }, [scene]);
}

function Splash() {
  return (
    <motion.div
      className="shell-splash"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.7, ease: [0.22, 0.61, 0.36, 1] } }}
      aria-label="Selah is loading"
      role="status"
    >
      <motion.div
        className="shell-splash__mark"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      >
        <span className="shell-splash__word">Selah</span>
        <span className="shell-splash__sub">Pause · Read · Reflect</span>
      </motion.div>
    </motion.div>
  );
}

/** Remember scroll positions per history entry; restore on back/forward, top otherwise. */
function useScrollMemory(): () => void {
  const location = useLocation();
  const navType = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const current = useRef(location.key);
  const pending = useRef<number | null>(null);

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  }, []);

  // Record the outgoing entry's position the moment the location changes.
  if (current.current !== location.key) {
    positions.current.set(current.current, window.scrollY);
    current.current = location.key;
    pending.current = navType === 'POP' ? (positions.current.get(location.key) ?? 0) : 0;
  }

  return () => {
    const y = pending.current ?? 0;
    pending.current = null;
    window.scrollTo(0, y);
    if (y > 0) {
      // Content may still be laying out (lazy chunks, async data): try again shortly.
      window.setTimeout(() => window.scrollTo(0, y), 120);
      window.setTimeout(() => window.scrollTo(0, y), 400);
    }
  };
}

function Shell() {
  const location = useLocation();
  const onboarded = useSettings((s) => s.onboarded);
  const immersive = useChromeStore((s) => s.immersive);
  const applyScroll = useScrollMemory();
  const atWelcome = location.pathname === ROUTES.welcome;
  // Opened in a browser that may never have seen Selah: no onboarding, no tab bar.
  const atAuthApp = location.pathname === ROUTES.authApp;

  useEffect(() => {
    initPwa();
    initNotifications();
    initSync();
  }, []);

  useEffect(() => {
    if (onboarded) void requestPersistentStorage();
  }, [onboarded]);

  if (!onboarded && !atWelcome && !atAuthApp) return <Navigate to={ROUTES.welcome} replace />;
  if (onboarded && atWelcome) return <Navigate to={ROUTES.today} replace />;

  return (
    <>
      <div className="shell-routes">
        <AnimatePresence mode="wait" initial={false} onExitComplete={applyScroll}>
          <motion.div key={location.pathname} variants={pageTransition} initial="hidden" animate="show" exit="exit">
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<Loader page />}>
                <Routes location={location}>
                  <Route path={ROUTES.today} element={<TodayPage />} />
                  <Route path={ROUTES.welcome} element={<WelcomePage />} />
                  <Route path={ROUTES.bible} element={<BiblePage />} />
                  <Route path={ROUTES.read} element={<ReaderPage />} />
                  <Route path={ROUTES.saved} element={<SavedPage />} />
                  <Route path={ROUTES.search} element={<SearchPage />} />
                  <Route path={ROUTES.journal} element={<JournalPage />} />
                  <Route path={ROUTES.journalNew} element={<ComposePage />} />
                  <Route path={ROUTES.journalEntry} element={<EntryPage />} />
                  <Route path={ROUTES.progress} element={<ProgressPage />} />
                  <Route path={ROUTES.settings} element={<SettingsPage />} />
                  <Route path={ROUTES.authApp} element={<AppAuthPage />} />
                  <Route path="*" element={<Navigate to={ROUTES.today} replace />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </motion.div>
        </AnimatePresence>
      </div>
      <TabBar hidden={immersive || atWelcome || atAuthApp} />
      <Toaster noDock={immersive || atWelcome || atAuthApp} />
    </>
  );
}

export function App() {
  const hydrated = useHydrated();
  const reduced = useReducedMotionPref();
  const motionPref = useSettings((s) => s.motion);
  const grain = useSettings((s) => s.grain);
  const scene = useScene();
  const dim = useChromeStore((s) => s.dim);
  useDocumentPrefs(reduced, scene);

  return (
    <MotionConfig reducedMotion={motionPref === 'reduced' ? 'always' : motionPref === 'full' ? 'never' : 'user'}>
      <div className="shell-root">
        <Backdrop scene={scene} dim={dim} reducedMotion={reduced} grain={grain} />
        <div className="shell-veil" aria-hidden />
        {hydrated && <Shell />}
        <AnimatePresence>{!hydrated && <Splash key="splash" />}</AnimatePresence>
      </div>
    </MotionConfig>
  );
}
