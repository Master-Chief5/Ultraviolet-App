import { beforeEach, describe, expect, it } from 'vitest';
import { useJournal } from '@/store/journal';
import { useProgress } from '@/store/progress';
import { useSaved } from '@/store/saved';
import { useSettings } from '@/store/settings';
import { CloudError, type CloudApi, type Remote } from './api';
import type { AccountData, SyncStatus } from './account';
import { emptyDoc, mergeDocs, stable, type SyncDoc } from './doc';
import { createSyncEngine } from './engine';
import { applyDoc, buildLocalDoc } from './local';
import { diffTombs, trackChanges, useSyncMeta, whileApplying } from './meta';

// ───────────────────────────── tombstone tracking ─────────────────────────────

describe('tombstone tracking', () => {
  let changes = 0;
  let stop: () => void;
  beforeEach(() => {
    stop?.();
    useJournal.getState().reset();
    useSaved.getState().reset();
    useProgress.getState().reset();
    useSyncMeta.getState().reset();
    changes = 0;
    stop = trackChanges(() => changes++, () => new Date('2026-11-28T10:00:00Z'));
  });

  it('records a deletion and forgets it on undo', () => {
    const e = useJournal.getState().add({ body: 'hello' });
    useJournal.getState().remove(e.id);
    expect(useSyncMeta.getState().journalDeleted).toEqual({ [e.id]: '2026-11-28T10:00:00.000Z' });
    useJournal.getState().restore(e);
    expect(useSyncMeta.getState().journalDeleted).toEqual({});

    const v = useSaved.getState().add(5);
    useSaved.getState().toggle(5);
    expect(Object.keys(useSyncMeta.getState().savedDeleted)).toEqual([v.id]);
    expect(changes).toBe(5);
  });

  it('records chapters un-ticked by hand, and settings changes', () => {
    useProgress.getState().markMany(['GEN.1', 'GEN.2']);
    useProgress.getState().unmark(['GEN.2']);
    expect(Object.keys(useSyncMeta.getState().unread)).toEqual(['GEN.2']);
    useSettings.getState().update({ name: 'Ann' });
    expect(useSyncMeta.getState().settingsUpdatedAt).toBe('2026-11-28T10:00:00.000Z');
    useSyncMeta.getState().patch({ settingsUpdatedAt: '' });
    useSettings.getState().update({ onboarded: true }); // device-only: not a synced change
    expect(useSyncMeta.getState().settingsUpdatedAt).toBe('');
  });

  it('records nothing while a merged document is applied', () => {
    const e = useJournal.getState().add({ body: 'hello' });
    changes = 0;
    whileApplying(() => useJournal.getState().replace({ entries: [], drafts: {} }));
    expect(useSyncMeta.getState().journalDeleted).toEqual({});
    const doc = buildLocalDoc();
    applyDoc({ ...doc, journal: { entries: [e], deleted: {} } });
    expect(useJournal.getState().entries.map((x) => x.id)).toEqual([e.id]);
    expect(changes).toBe(0);
  });

  it('diffTombs returns null when nothing was removed or restored', () => {
    expect(diffTombs({}, ['a'], ['a', 'b'], 'now')).toBeNull();
  });
});

// ───────────────────────────── engine against a fake API ─────────────────────────────

class FakeCloud implements Pick<CloudApi, 'get' | 'put' | 'refresh'> {
  version = 0;
  doc: SyncDoc | null = null;
  offline = false;
  unauthorized = false;
  /** Writes slipped in by "another device" just before our PUT lands */
  race: SyncDoc[] = [];
  puts = 0;
  refreshes = 0;
  private check() {
    if (this.offline) throw new CloudError(0, 'offline');
    if (this.unauthorized) throw new CloudError(401, 'unauthorized');
  }
  async get(): Promise<Remote> {
    this.check();
    return { version: this.version, doc: this.doc ? JSON.parse(JSON.stringify(this.doc)) : null };
  }
  async put(_t: string, base: number, doc: unknown) {
    this.check();
    const other = this.race.shift();
    if (other) {
      this.doc = other;
      this.version++;
    }
    if (base !== this.version) throw new CloudError(409, 'conflict', { version: this.version, doc: this.doc });
    this.puts++;
    this.doc = JSON.parse(JSON.stringify(doc));
    return { version: ++this.version };
  }
  async refresh() {
    this.refreshes++;
    return { token: 'fresh', expiresAt: '2027-03-01T00:00:00.000Z', user: { sub: '1', email: 'a@b.c', name: 'A', picture: '' } };
  }
}

const entry = (id: string, at: string) => ({ id, kind: 'reflection' as const, createdAt: at, updatedAt: at, day: at.slice(0, 10), title: '', body: id, tags: [], via: 'typed' as const, pinned: false, daily: false });
const withEntries = (...ids: string[]) => {
  const d = emptyDoc();
  d.journal.entries = ids.map((id, i) => entry(id, `2026-11-0${i + 1}T08:00:00.000Z`));
  return d;
};

function setup(local: SyncDoc, cloud = new FakeCloud()) {
  const device = { doc: local, applied: 0 };
  let account: Pick<AccountData, 'token' | 'tokenExpiresAt' | 'firstSyncDone'> & { status?: SyncStatus; version?: number } = {
    token: 't',
    tokenExpiresAt: '2027-02-01T00:00:00.000Z',
    firstSyncDone: false,
  };
  let note: string | null = null;
  let online = true;
  const engine = createSyncEngine({
    api: cloud,
    account: () => account,
    patch: (p) => (account = { ...account, ...p }),
    signOut: (n) => {
      note = n;
      account = { ...account, token: null, status: 'signed-out' };
    },
    local: () => device.doc,
    apply: (doc) => {
      device.doc = doc;
      device.applied++;
    },
    now: () => new Date('2026-11-28T10:00:00Z'),
    online: () => online,
  });
  return {
    engine,
    cloud,
    device,
    get account() {
      return account;
    },
    get note() {
      return note;
    },
    setOnline: (v: boolean) => (online = v),
  };
}

const ids = (d: SyncDoc) => d.journal.entries.map((e) => e.id).sort();

describe('sync engine', () => {
  it('first sync uploads; a second device pulls, merges and pushes the union', async () => {
    const a = setup(withEntries('a1'));
    const out = await a.engine.sync();
    expect(out).toMatchObject({ ok: true, first: true, cloudHadData: false, arrived: { entries: 0 } });
    expect(a.cloud.puts).toBe(1);
    expect(a.account.version).toBe(1);

    const b = setup(withEntries('b1'), a.cloud);
    const outB = await b.engine.sync();
    expect(outB).toMatchObject({ ok: true, cloudHadData: true, arrived: { entries: 1 } });
    expect(ids(b.device.doc)).toEqual(['a1', 'b1']);
    expect(ids(a.cloud.doc!)).toEqual(['a1', 'b1']);

    // Nothing new: no apply, no push.
    a.device.doc = mergeDocs(a.device.doc, a.cloud.doc!);
    const before = a.cloud.puts;
    await a.engine.sync();
    expect(a.cloud.puts).toBe(before);
  });

  it('on 409 merges with the newer copy and retries', async () => {
    const t = setup(withEntries('mine'));
    t.cloud.race.push(withEntries('theirs'));
    const out = await t.engine.sync();
    expect(out.ok).toBe(true);
    expect(ids(t.cloud.doc!)).toEqual(['mine', 'theirs']);
    expect(ids(t.device.doc)).toEqual(['mine', 'theirs']);
    expect(t.account.version).toBe(2);
  });

  it('offline: nothing lost, status offline, the next run catches up', async () => {
    const t = setup(withEntries('x'));
    t.setOnline(false);
    expect((await t.engine.sync()).status).toBe('offline');
    t.setOnline(true);
    t.cloud.offline = true;
    expect((await t.engine.sync()).status).toBe('offline');
    expect(t.account.status).toBe('offline');
    expect(ids(t.device.doc)).toEqual(['x']);
    t.cloud.offline = false;
    expect((await t.engine.sync()).ok).toBe(true);
    expect(ids(t.cloud.doc!)).toEqual(['x']);
  });

  it('401: signed out with a note, local data untouched', async () => {
    const t = setup(withEntries('x'));
    t.cloud.unauthorized = true;
    expect((await t.engine.sync()).status).toBe('signed-out');
    expect(t.account.token).toBeNull();
    expect(t.note).toMatch(/sign in again/);
    expect(ids(t.device.doc)).toEqual(['x']);
  });

  it('refreshes a token with less than 30 days left', async () => {
    const t = setup(emptyDoc());
    t.cloud.refreshes = 0;
    await t.engine.sync();
    expect(t.cloud.refreshes).toBe(0);
    const u = setup(emptyDoc());
    (u.account as { tokenExpiresAt: string }).tokenExpiresAt = '2026-12-10T00:00:00.000Z';
    await u.engine.sync();
    expect(u.cloud.refreshes).toBe(1);
    expect(u.account.token).toBe('fresh');
  });

  it('serialises runs (one queued run at most)', async () => {
    const t = setup(withEntries('x'));
    const [r1, r2, r3] = [t.engine.sync(), t.engine.sync(), t.engine.sync()];
    expect(r2).toBe(r3);
    await Promise.all([r1, r2]);
    expect(t.cloud.puts).toBe(1);
  });

  it('deletions travel: a tombstone from one device removes the entry on the other', async () => {
    const a = setup(withEntries('keep', 'gone'));
    await a.engine.sync();
    const b = setup(emptyDoc(), a.cloud);
    await b.engine.sync();
    expect(ids(b.device.doc)).toEqual(['gone', 'keep']);
    const del = JSON.parse(JSON.stringify(b.device.doc)) as SyncDoc;
    del.journal.entries = del.journal.entries.filter((e) => e.id !== 'gone');
    del.journal.deleted = { gone: '2026-11-28T09:00:00.000Z' };
    b.device.doc = del;
    await b.engine.sync();
    await a.engine.sync();
    expect(ids(a.device.doc)).toEqual(['keep']);
    expect(stable(a.device.doc)).toBe(stable(a.cloud.doc));
  });
});
