import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import { BookOpen, ChartNoAxesColumn, Feather, Search, Sunrise } from 'lucide-react';
import type { ReactNode } from 'react';
import { SPRING_SNAPPY } from '@/ui/motion';
import { ROUTES } from './routes';
import './shell.css';

interface Tab {
  to: string;
  label: string;
  icon: ReactNode;
  /** Path prefixes that keep this tab highlighted */
  match: string[];
}

const TABS: Tab[] = [
  { to: ROUTES.today, label: 'Today', icon: <Sunrise />, match: ['/'] },
  { to: ROUTES.bible, label: 'Bible', icon: <BookOpen />, match: ['/bible', '/read', '/saved'] },
  { to: ROUTES.search, label: 'Search', icon: <Search />, match: ['/search'] },
  { to: ROUTES.journal, label: 'Journal', icon: <Feather />, match: ['/journal'] },
  { to: ROUTES.progress, label: 'Journey', icon: <ChartNoAxesColumn />, match: ['/progress'] },
];

function isActive(tab: Tab, pathname: string): boolean {
  return tab.match.some((m) => (m === '/' ? pathname === '/' : pathname === m || pathname.startsWith(`${m}/`)));
}

/** The floating glass dock. Hidden on immersive screens. */
export function TabBar({ hidden }: { hidden: boolean }) {
  const { pathname } = useLocation();
  return (
    <motion.nav
      className="shell-dock"
      aria-label="Main"
      initial={false}
      animate={hidden ? { y: 120, opacity: 0 } : { y: 0, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 30 }}
      style={{ pointerEvents: hidden ? 'none' : 'auto' }}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
    >
      <div className="glass glass--strong shell-dock__bar">
        {TABS.map((tab) => {
          const active = isActive(tab, pathname);
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className="shell-dock__tab"
              aria-current={active ? 'page' : undefined}
              data-active={active || undefined}
              end={tab.to === '/'}
            >
              {active && <motion.span layoutId="dock-pill" className="shell-dock__pill" transition={SPRING_SNAPPY} />}
              <span className="shell-dock__icon">{tab.icon}</span>
              <span className="shell-dock__label">{tab.label}</span>
            </NavLink>
          );
        })}
      </div>
    </motion.nav>
  );
}
