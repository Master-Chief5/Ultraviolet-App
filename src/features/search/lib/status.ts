import type { EngineStatus, TranslationId } from '@/search';

export interface StatusLine {
  text: string;
  busy: boolean;
  tone: 'quiet' | 'ready' | 'error';
}

/** Turn the worker status into one quiet line for the screen. */
export function describeStatus(s: EngineStatus, translation: TranslationId): StatusLine {
  const wordsReady = s.lexical === 'ready' && s.translations.includes(translation);
  if (s.lexical === 'error' && !wordsReady) return { text: 'Search could not start', busy: false, tone: 'error' };
  if (!wordsReady) return { text: 'Preparing search…', busy: true, tone: 'quiet' };
  if (s.topics === 'loading') return { text: 'Gathering topics…', busy: true, tone: 'quiet' };
  if (s.semanticEnabled && s.semantic === 'loading') {
    const pct = s.progress !== undefined ? ` ${Math.round(Math.max(0, Math.min(1, s.progress)) * 100)}%` : '';
    return { text: `Loading meaning search…${pct}`, busy: true, tone: 'quiet' };
  }
  if (s.semanticEnabled && s.semantic === 'ready') return { text: 'Meaning search ready', busy: false, tone: 'ready' };
  if (s.semanticEnabled && s.semantic === 'error') return { text: 'Word search ready · meaning search unavailable', busy: false, tone: 'quiet' };
  return { text: 'Word search ready', busy: false, tone: 'ready' };
}

export function formatBytes(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}
