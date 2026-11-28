/**
 * React binding for DictationController over the browser's Web Speech API.
 *
 *   const d = useDictation({ onFinal: (text) => insert(text) });
 *   <button onClick={d.toggle}>…</button>  <span ref={d.meterRef} />
 *
 * Releases the microphone on unmount and when the page is hidden. Activity pulses are written
 * straight to `meterRef` as a CSS variable (--journal-level), so the listening light reacts
 * without re-rendering React.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { haptic } from '@/lib/platform';
import { useSettings } from '@/store';
import {
  DictationController,
  type DictationSnapshot,
  type RecognizerFactory,
  type RecognizerLike,
} from './dictation';

type Ctor = new () => RecognizerLike;

export function recognizerFactory(): RecognizerFactory | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return C ? () => new C() : undefined;
}

export interface UseDictation {
  snap: DictationSnapshot;
  supported: boolean;
  listening: boolean;
  start: () => void;
  stop: () => void;
  toggle: () => void;
  /** Stop at once; keeps unsettled words when flush is true */
  cancel: (flush?: boolean) => void;
  dismiss: () => void;
  meterRef: RefObject<HTMLElement | null>;
}

export function useDictation({ onFinal }: { onFinal: (text: string) => void }): UseDictation {
  const [snap, setSnap] = useState<DictationSnapshot>({ status: 'idle', interim: '' });
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;
  const meterRef = useRef<HTMLElement | null>(null);
  const decay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const ctrl = useRef<DictationController | null>(null);
  const supported = useMemo(() => !!recognizerFactory(), []);

  // Created in an effect (not during render) so StrictMode's mount/unmount/mount gets a live one.
  useEffect(() => {
    const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
    const controller = new DictationController({
      createRecognizer: recognizerFactory(),
      lang: () =>
        useSettings.getState().speechLang ||
        (typeof navigator !== 'undefined' ? navigator.language : '') ||
        'en-US',
      onFinal: (t) => onFinalRef.current(t),
      onChange: (s) => setSnap(s),
      onActivity: (level) => {
        const el = meterRef.current;
        if (!el) return;
        el.style.setProperty('--journal-level', level.toFixed(2));
        if (decay.current) clearTimeout(decay.current);
        decay.current = setTimeout(() => el.style.setProperty('--journal-level', '0'), 260);
      },
      quirks: { android },
    });
    ctrl.current = controller;
    const away = () => controller.suspend();
    const onVis = () => {
      if (document.visibilityState === 'hidden') away();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', away);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', away);
      if (decay.current) clearTimeout(decay.current);
      controller.dispose();
      if (ctrl.current === controller) ctrl.current = null;
      setSnap({ status: 'idle', interim: '' });
    };
  }, []);

  const listening = snap.status === 'listening' || snap.status === 'requesting';

  const start = useCallback(() => {
    haptic(12);
    ctrl.current?.start();
  }, []);
  const stop = useCallback(() => {
    haptic([8, 40, 8]);
    ctrl.current?.stop();
  }, []);
  const toggle = useCallback(() => {
    const s = ctrl.current?.snapshot.status;
    if (s === 'listening' || s === 'requesting') stop();
    else start();
  }, [start, stop]);
  const cancel = useCallback((flush = true) => ctrl.current?.cancel(flush), []);
  const dismiss = useCallback(() => ctrl.current?.dismiss(), []);

  return { snap, supported, listening, start, stop, toggle, cancel, dismiss, meterRef };
}
