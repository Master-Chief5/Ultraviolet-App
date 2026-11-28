/**
 * Dev-only Playwright helpers for looking at the running app (screenshots, smoke flows).
 * Not part of the app or its build.
 *
 *   const { launch, openApp, demoState, shot } = require('./scripts/dev/pw.cjs');
 *   const browser = await launch();
 *   const page = await openApp(browser, 'http://localhost:5173/progress', { state: demoState() });
 *   await shot(page, '/tmp/out/progress.png');
 *
 * State is seeded through localStorage, which the app's storage layer reads when IndexedDB has
 * nothing yet for a key (each openApp() call uses a fresh browser context, so that is always true).
 */
const { chromium, devices } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const COUNTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/verse-counts.json'), 'utf8'));
const IDS = 'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' ');
const ALL_KEYS = IDS.flatMap((id, b) => COUNTS[b].map((_, c) => `${id}.${c + 1}`));

/** Chromium with software WebGL so the cinematic backdrop renders headless. */
async function launch(opts = {}) {
  return chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    ...opts,
  });
}

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A realistic, already-onboarded user.
 *  days:        how many days of history (default 46)
 *  streak:      length of the current streak ending yesterday (default 9) — today is left unread
 *  todayDone:   mark today's daily reading complete (default false)
 *  manualBooks: books ticked off manually (default ['JHN', 'PHP', 'RUT'])
 *  entries:     journal entries (default 9)
 *  settings:    overrides merged into settings
 *  empty:       onboarded but with no history at all
 */
function demoState(o = {}) {
  const { days = 46, streak = 9, todayDone = false, manualBooks = ['JHN', 'PHP', 'RUT'], entries = 9, settings = {}, empty = false } = o;
  const now = new Date();
  const rand = rng(o.seed ?? 20261128);
  const read = {};
  const log = [];
  const daily = {};
  const pool = ALL_KEYS.filter((k) => !manualBooks.some((b) => k.startsWith(b + '.')));
  const pickKey = () => {
    for (let i = 0; i < 50; i++) {
      const k = pool[Math.floor(rand() * pool.length)];
      if (!read[k]) return k;
    }
    return pool[0];
  };
  if (!empty) {
    for (const b of manualBooks) {
      const bi = IDS.indexOf(b);
      const iso = new Date(now.getTime() - days * 86400000).toISOString();
      COUNTS[bi].forEach((_, c) => (read[`${b}.${c + 1}`] = { first: iso, last: iso, count: 1 }));
    }
    for (let back = days; back >= 1; back--) {
      const inStreak = back <= streak;
      if (!inStreak && (back === streak + 1 || rand() < 0.3)) continue; // gaps before the streak
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 7, Math.floor(rand() * 50), 0);
      const key = pickKey();
      const iso = d.toISOString();
      read[key] = { first: iso, last: iso, count: 1 };
      log.push({ key, at: iso, day: dayKey(d), source: 'daily' });
      daily[dayKey(d)] = { key, scope: 'whole', drawnAt: iso, rerolls: 0, passed: [], completedAt: iso };
      if (rand() < 0.25) {
        const extra = pickKey();
        const iso2 = new Date(d.getTime() + 3600000).toISOString();
        read[extra] = { first: iso2, last: iso2, count: 1 };
        log.push({ key: extra, at: iso2, day: dayKey(d), source: 'reader' });
      }
    }
  }
  const todayEntry = { key: o.todayKey ?? 'PSA.27', scope: 'whole', drawnAt: now.toISOString(), rerolls: 0, passed: [] };
  if (todayDone) {
    todayEntry.completedAt = now.toISOString();
    read[todayEntry.key] = { first: now.toISOString(), last: now.toISOString(), count: 1 };
    log.push({ key: todayEntry.key, at: now.toISOString(), day: dayKey(now), source: 'daily' });
  }
  daily[dayKey(now)] = todayEntry;

  const SAMPLE = [
    ['PSA', 27, 'One thing I ask', 'What stood out today was the single-mindedness of it — "one thing I ask." My prayers are usually a list. David narrows everything down to presence. I want to want that.', 'peaceful', ['presence', 'prayer'], 'typed'],
    ['ROM', 8, 'No condemnation', 'I keep reading verse 1 like it is conditional on how the week went. It is not. Therefore — because of everything before it — there is now no condemnation. Sat with that for a long time.', 'grateful', ['grace'], 'voice'],
    ['JHN', 15, 'Abide', 'Branches do not strain to produce fruit. They stay connected. I have been straining. The invitation is to remain, not to perform.', 'convicted', ['abiding', 'rest'], 'typed'],
    ['ISA', 40, 'Those who wait', 'Waiting is not passive here. It is hope with its eyes open. Strength gets renewed in the waiting, not after it.', 'hopeful', ['waiting', 'strength'], 'mixed'],
    ['PRO', 3, 'Lean not', 'Trust with all your heart is a lot to ask on a day when I understand so little. But maybe that is exactly the day it is for.', 'curious', ['trust', 'wisdom'], 'typed'],
    ['MAT', 6, 'Do not worry', 'Read this out loud twice. The birds are not anxious and they are fed. I am far more anxious and far more loved. Lord, teach me to seek first.', 'encouraged', ['anxiety', 'provision'], 'voice'],
    ['LAM', 3, 'New every morning', 'In the middle of the saddest book: great is Your faithfulness. Mercy does not run out overnight.', 'heavy', ['mercy', 'grief'], 'typed'],
    ['PHP', 4, 'Rejoice always', 'Paul writes this from prison. Joy is apparently not about circumstances. The peace that guards — I asked for that tonight.', 'joyful', ['joy', 'peace'], 'typed'],
    ['GEN', 22, 'The Lord will provide', 'A hard chapter. Abraham walks three days toward the thing he fears most and God meets him at the top. I do not fully understand it, but I see that He provides.', 'curious', ['faith', 'provision'], 'voice'],
    ['1CO', 13, 'Love is patient', 'Swapped my name in for "love" and winced. Patient? Kind? Not easily angered? A mirror, and a prayer.', 'convicted', ['love'], 'typed'],
  ];
  const journal = [];
  if (!empty) {
    for (let i = 0; i < Math.min(entries, SAMPLE.length); i++) {
      const [bookId, chapter, title, body, mood, tags, via] = SAMPLE[i];
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (i * 2 + 1), 7, 40 + i, 0);
      const iso = d.toISOString();
      journal.push({ id: `demo-${i}`, kind: i === 3 ? 'prayer' : 'reflection', createdAt: iso, updatedAt: iso, day: dayKey(d), ref: { bookId, chapter }, title, body, mood, tags, via, pinned: i === 1, daily: i % 2 === 0 });
    }
  }
  const ordOf = (bookId, chapter, verse) => {
    const bi = IDS.indexOf(bookId);
    let n = 0;
    for (let b = 0; b < bi; b++) n += COUNTS[b].reduce((a, x) => a + x, 0);
    for (let c = 0; c < chapter - 1; c++) n += COUNTS[bi][c];
    return n + verse - 1;
  };
  const saved = empty
    ? []
    : [
        ['PSA', 46, 10, 'gold'], ['ROM', 8, 28, 'rose'], ['JHN', 14, 27, 'sage'], ['ISA', 41, 10, 'gold'], ['PHP', 4, 6, 'sky'], ['LAM', 3, 22, 'gold'],
      ].map(([b, c, v, color], i) => ({ id: `saved-${i}`, startOrd: ordOf(b, c, v), endOrd: ordOf(b, c, v) + (i === 4 || i === 5 ? 1 : 0), createdAt: new Date(now.getTime() - i * 3 * 86400000).toISOString(), color }));

  return {
    settings: {
      onboarded: true, name: 'Munashe', translation: 'bsb', scope: 'whole', readerScale: 1, readerLeading: 1.75, readerFont: 'serif', verseNumbers: true,
      scene: 'auto', motion: 'system', grain: true, haptics: true, semanticSearch: true, speechLang: '',
      reminder: { enabled: true, time: '07:30', push: false, eveningNudge: false }, seed: 123456789,
      since: new Date(now.getTime() - days * 86400000).toISOString(), ...settings,
    },
    progress: { read, log },
    daily: { days: daily },
    journal: { entries: journal, drafts: {} },
    saved: { verses: saved },
  };
}

/** A brand-new install (shows the welcome flow). */
function freshState() {
  return null;
}

/**
 * Open the app with seeded state in a fresh context and wait until it has hydrated.
 *  viewport: { width, height } (default 390×844)   dpr: deviceScaleFactor (default 2; use 1 for checks only you look at)
 *  device:   a Playwright device name (e.g. 'iPhone 14') instead of viewport/dpr
 *  state:    demoState(...) or null for a first-run install
 *  reducedMotion: 'reduce' | 'no-preference'
 *  permissions: e.g. ['notifications', 'microphone']
 */
async function openApp(browser, url, o = {}) {
  const { viewport = { width: 390, height: 844 }, dpr = 2, device, state = demoState(), reducedMotion = 'no-preference', permissions, waitFor } = o;
  const ctx = await browser.newContext(
    device
      ? { ...devices[device], reducedMotion, permissions }
      : { viewport, deviceScaleFactor: dpr, reducedMotion, permissions, hasTouch: viewport.width < 800, isMobile: viewport.width < 800 },
  );
  const page = await ctx.newPage();
  page.consoleMessages = [];
  page.on('console', (m) => page.consoleMessages.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => page.consoleMessages.push(`[pageerror] ${e.message}`));
  if (state) {
    await page.addInitScript((s) => {
      try {
        if (localStorage.getItem('selah:seeded')) return;
        for (const k of ['settings', 'progress', 'daily', 'journal', 'saved']) {
          localStorage.setItem(`selah:${k}`, JSON.stringify({ state: s[k], version: 1 }));
        }
        localStorage.setItem('selah:seeded', '1');
      } catch (e) {
        console.error('seed failed', e);
      }
    }, state);
  }
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(waitFor ?? 'main, [data-screen]', { timeout: 20000 });
  await page.waitForTimeout(o.settle ?? 1400); // let entrance animations finish
  return page;
}

/** Screenshot helper (creates the directory). fullPage defaults to false. */
async function shot(page, file, o = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, fullPage: false, ...o });
  return file;
}

/** Console errors/warnings captured so far (ignores noisy dev-server lines). */
function problems(page) {
  return (page.consoleMessages || []).filter((m) => /^\[(error|pageerror|warning)\]/.test(m) && !/\[vite\]|Download the React DevTools|GL Driver Message|GPU stall due to ReadPixels|You have Reduced Motion enabled/.test(m));
}

module.exports = { launch, openApp, demoState, freshState, shot, problems, ALL_KEYS, IDS, dayKey };
