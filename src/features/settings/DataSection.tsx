/** Your data: storage persistence, backup export/import, erase everything. */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DatabaseZap, FileDown, FileUp, ShieldCheck, Trash2 } from 'lucide-react';
import { requestPersistentStorage } from '@/store';
import {
  downloadBackup,
  eraseAll,
  parseBackup,
  restoreBackup,
  summarizeBackup,
  type BackupFile,
  type BackupSummary,
} from '@/lib/backup';
import { formatLongDate } from '@/lib/dates';
import { ROUTES } from '@/app/routes';
import { clearNotify } from '@/notifications/db';
import { Button, RowItem, Sheet, toast } from '@/ui';
import { ICON, Section } from './parts';

interface StorageInfo {
  persisted: boolean | null;
  usage?: number;
}

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function summaryLine(s: BackupSummary): string {
  return [
    plural(s.chapters, 'chapter'),
    plural(s.entries, 'reflection'),
    plural(s.saved, 'saved verse'),
    plural(s.days, 'day'),
  ].join(' · ');
}

export function DataSection() {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [storage, setStorage] = useState<StorageInfo>({ persisted: null });
  const [pending, setPending] = useState<{
    file: BackupFile;
    summary: BackupSummary;
    name: string;
  } | null>(null);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [confirm, setConfirm] = useState('');

  const refreshStorage = async () => {
    try {
      const [persisted, estimate] = await Promise.all([
        navigator.storage?.persisted?.() ?? Promise.resolve(null),
        navigator.storage?.estimate?.() ?? Promise.resolve(undefined),
      ]);
      setStorage({ persisted, usage: estimate?.usage });
    } catch {
      setStorage({ persisted: null });
    }
  };

  useEffect(() => {
    void refreshStorage();
  }, []);

  const protect = async () => {
    const ok = await requestPersistentStorage();
    await refreshStorage();
    if (ok) toast.success('Your data is now protected from automatic clean-up.');
    else toast('The browser did not agree yet. Installing Selah usually helps.');
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackup(text);
      setPending({ file: parsed, summary: summarizeBackup(parsed), name: file.name });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'That file could not be read as a Selah backup.',
      );
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const apply = (mode: 'merge' | 'replace') => {
    if (!pending) return;
    try {
      const result = restoreBackup(pending.file, mode);
      setPending(null);
      toast.success(
        mode === 'merge' ? `Merged · ${summaryLine(result)}` : `Restored · ${summaryLine(result)}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The backup could not be restored.');
    }
  };

  const erase = () => {
    eraseAll();
    void clearNotify();
    setEraseOpen(false);
    navigate(ROUTES.welcome, { replace: true });
  };

  const storageText =
    storage.persisted === null
      ? 'Stored only on this device'
      : storage.persisted
        ? 'Protected from automatic clean-up'
        : 'The browser may clear it if space runs low';

  return (
    <Section
      id="data"
      title="Your data"
      note="Everything you read and write stays on this device. A backup is a single file you keep."
    >
      <RowItem
        icon={storage.persisted ? <ShieldCheck {...ICON} /> : <DatabaseZap {...ICON} />}
        title="On this device"
        description={`${storageText}${storage.usage ? ` · ${formatBytes(storage.usage)} used` : ''}`}
        trailing={
          storage.persisted === false ? (
            <Button size="sm" variant="outline" onClick={() => void protect()}>
              Protect
            </Button>
          ) : undefined
        }
      />
      <RowItem
        icon={<FileDown {...ICON} />}
        title="Export backup"
        description="Progress, reflections, saved verses and settings"
        onClick={() => {
          downloadBackup().then(
            (how) => {
              if (how === 'saved') toast.success('Backup saved to your downloads.');
            },
            () => toast.error('The backup could not be created.'),
          );
        }}
      />
      <RowItem
        icon={<FileUp {...ICON} />}
        title="Import backup"
        description="Merge or replace from a file"
        onClick={() => fileRef.current?.click()}
      />
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a backup file"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      <RowItem
        icon={<Trash2 {...ICON} />}
        className="settings-danger-row"
        title="Erase everything"
        description="Remove all of your data from this device"
        onClick={() => {
          setConfirm('');
          setEraseOpen(true);
        }}
      />

      <Sheet
        open={pending !== null}
        onClose={() => setPending(null)}
        title="Restore a backup"
        footer={
          <div className="row row--wrap settings-sheet-actions">
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => apply('replace')}>
              Replace
            </Button>
            <Button variant="primary" onClick={() => apply('merge')}>
              Merge
            </Button>
          </div>
        }
      >
        {pending && (
          <div className="stack settings-sheet">
            <p className="settings-backup-summary">
              <span className="eyebrow">
                {pending.summary.exportedAt
                  ? `Exported ${formatLongDate(new Date(pending.summary.exportedAt))}`
                  : pending.name}
              </span>
              <span className="settings-backup-summary__line">{summaryLine(pending.summary)}</span>
            </p>
            <p className="muted">
              <strong>Merge</strong> keeps everything on this device and adds what the backup holds.{' '}
              <strong>Replace</strong> makes this device exactly like the backup.
            </p>
          </div>
        )}
      </Sheet>

      <Sheet
        open={eraseOpen}
        onClose={() => setEraseOpen(false)}
        title="Erase everything?"
        footer={
          <div className="row settings-sheet-actions">
            <Button variant="ghost" onClick={() => setEraseOpen(false)}>
              Keep my data
            </Button>
            <Button variant="danger" disabled={confirm.trim() !== 'ERASE'} onClick={erase}>
              Erase
            </Button>
          </div>
        }
      >
        <form
          className="stack settings-sheet"
          onSubmit={(e) => {
            e.preventDefault();
            if (confirm.trim() === 'ERASE') erase();
          }}
        >
          <p>
            Your reading history, reflections, saved verses and settings will be removed from this
            device. This cannot be undone — export a backup first if you might want them back.
          </p>
          <label className="settings-erase-label" htmlFor="settings-erase">
            Type <strong>ERASE</strong> to confirm
          </label>
          <input
            id="settings-erase"
            className="field"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </form>
      </Sheet>
    </Section>
  );
}
