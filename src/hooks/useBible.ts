import { useEffect, useState } from 'react';
import {
  chapterVerses,
  getLoadedTranslation,
  loadTranslation,
  type TranslationData,
  type TranslationId,
  type Verse,
} from '@/lib/bible';
import type { BookId } from '@/lib/canon';
import { useSettings } from '@/store/settings';

export interface AsyncData<T> {
  data: T | undefined;
  loading: boolean;
  error: Error | undefined;
  /** Try again after an error */
  retry: () => void;
}

/** Load a translation (defaults to the one chosen in Settings). Cached; instant after first load. */
export function useTranslation(id?: TranslationId): AsyncData<TranslationData> {
  const preferred = useSettings((s) => s.translation);
  const tid = id ?? preferred;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ id: TranslationId; data?: TranslationData; error?: Error }>(() => ({
    id: tid,
    data: getLoadedTranslation(tid),
  }));

  useEffect(() => {
    let alive = true;
    const ready = getLoadedTranslation(tid);
    if (ready) {
      setState({ id: tid, data: ready });
      return;
    }
    setState({ id: tid });
    loadTranslation(tid).then(
      (data) => alive && setState({ id: tid, data }),
      (error: unknown) => alive && setState({ id: tid, error: error instanceof Error ? error : new Error(String(error)) }),
    );
    return () => {
      alive = false;
    };
  }, [tid, attempt]);

  const current = state.id === tid ? state : { id: tid, data: getLoadedTranslation(tid), error: undefined };
  return {
    data: current.data,
    error: current.error,
    loading: !current.data && !current.error,
    retry: () => setAttempt((n) => n + 1),
  };
}

export interface ChapterData {
  translation: TranslationData;
  verses: Verse[];
}

/** The verses of one chapter in the user's translation. */
export function useChapter(bookId: BookId | undefined, chapter: number | undefined, id?: TranslationId): AsyncData<ChapterData> {
  const t = useTranslation(id);
  const data =
    t.data && bookId && chapter ? { translation: t.data, verses: chapterVerses(t.data, bookId, chapter) } : undefined;
  return { data, loading: t.loading, error: t.error, retry: t.retry };
}
