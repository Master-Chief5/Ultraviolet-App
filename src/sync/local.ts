/** Reading the stores into a sync document, and writing a merged document back into them. */
import { useSettings, settingsSnapshot } from '@/store/settings';
import { useProgress, progressSnapshot } from '@/store/progress';
import { useDaily, dailySnapshot } from '@/store/daily';
import { useJournal } from '@/store/journal';
import { useSaved, savedSnapshot } from '@/store/saved';
import { SYNC_SCHEMA, sameDoc, syncedSettings, visibleProgress, type SyncDoc } from './doc';
import { metaSnapshot, useSyncMeta, whileApplying } from './meta';

export function buildLocalDoc(): SyncDoc {
  const meta = metaSnapshot();
  const p = progressSnapshot();
  return {
    schema: SYNC_SCHEMA,
    settings: { data: syncedSettings(settingsSnapshot()), updatedAt: meta.settingsUpdatedAt },
    progress: { read: p.read, log: p.log, unread: meta.unread },
    daily: dailySnapshot(),
    journal: { entries: useJournal.getState().entries, deleted: meta.journalDeleted },
    saved: { verses: savedSnapshot().verses, deleted: meta.savedDeleted },
  };
}

/** Write a merged document into the stores (only the parts that changed). Not recorded as local edits. */
export function applyDoc(doc: SyncDoc, local: SyncDoc = buildLocalDoc()): void {
  whileApplying(() => {
    if (doc.settings.data && !sameDoc(doc.settings.data, local.settings.data)) {
      const cur = settingsSnapshot();
      useSettings.getState().update({
        ...doc.settings.data,
        onboarded: cur.onboarded,
        reminder: { ...cur.reminder, ...doc.settings.data.reminder, push: cur.reminder.push },
      });
    }
    const progress = visibleProgress(doc.progress);
    if (!sameDoc([progress.read, progress.log], [local.progress.read, local.progress.log])) {
      useProgress.getState().replace({ read: progress.read, log: progress.log });
    }
    if (!sameDoc(doc.daily, local.daily)) useDaily.getState().replace(doc.daily);
    if (!sameDoc(doc.journal.entries, local.journal.entries)) {
      useJournal.getState().replace({ entries: doc.journal.entries, drafts: useJournal.getState().drafts });
    }
    if (!sameDoc(doc.saved.verses, local.saved.verses)) useSaved.getState().replace({ verses: doc.saved.verses });
    useSyncMeta.getState().patch({
      journalDeleted: doc.journal.deleted,
      savedDeleted: doc.saved.deleted,
      unread: doc.progress.unread,
      settingsUpdatedAt: doc.settings.updatedAt,
    });
  });
}
