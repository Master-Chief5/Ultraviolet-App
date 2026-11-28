import { useEffect, useRef, useState } from 'react';
import { animate } from 'motion/react';
import { EASE_OUT } from '@/ui';

/**
 * A number that eases from where it was to `target` (from 0 on first mount).
 * Instant when motion is reduced.
 */
export function useCountUp(target: number, reduced: boolean, duration = 1.2, delay = 0.2): number {
  const [value, setValue] = useState(reduced ? target : 0);
  const from = useRef(reduced ? target : 0);

  useEffect(() => {
    if (reduced || !Number.isFinite(target)) {
      from.current = target;
      setValue(target);
      return;
    }
    const controls = animate(from.current, target, {
      duration,
      delay,
      ease: EASE_OUT,
      onUpdate: (v) => {
        from.current = v;
        setValue(v);
      },
    });
    return () => controls.stop();
  }, [target, reduced, duration, delay]);

  return value;
}
