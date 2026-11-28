import { useEffect, useState } from 'react';
import { msUntilMidnight, todayKey, type DayKey } from '@/lib/dates';

/** The current local day key; updates itself at midnight and when the app returns to the foreground. */
export function useTodayKey(): DayKey {
  const [day, setDay] = useState(todayKey);
  useEffect(() => {
    let timer: number;
    const tick = () => {
      setDay(todayKey());
      timer = window.setTimeout(tick, msUntilMidnight());
    };
    timer = window.setTimeout(tick, msUntilMidnight());
    const onVisible = () => {
      if (document.visibilityState === 'visible') setDay(todayKey());
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);
  return day;
}
