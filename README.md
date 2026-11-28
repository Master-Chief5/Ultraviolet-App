# Selah

Selah is a quiet, cinematic Bible companion that runs as an installable web app. Each day it
draws one chapter for you to read, gives you a place to write back, and keeps a gentle record of
how much of Scripture you have walked through. Everything you write and read stays on your own
device.

The name comes from the Psalms, where *selah* seems to ask the reader to stop and consider what
was just said.

## What it does

**A daily reading.** Each day Selah draws a chapter at random from the chapters you have not read
yet, so over time it walks you through the whole Bible without a fixed plan. You choose where it
draws from: the whole Bible, the Old or New Testament, the Gospels, Psalms & Wisdom, or the
Letters. If today's chapter is not the right one, you can draw another up to three times a day.
Once every chapter in a scope has been read, it starts revisiting the ones you read longest ago.

**The reader.** Three public-domain translations are bundled: the Berean Standard Bible (the
default), the King James Version and the World English Bible. You can change the text size, line
spacing and typeface, show or hide verse numbers, select verses to copy, treasure (save) them or
write about them, and move chapter by chapter. Finishing the daily chapter ends with a short
completion moment and an invitation to reflect.

**Progress.** The Journey tab shows a verse-weighted percentage of the Bible read (a long chapter
counts for more than a short one), Old and New Testament totals, your current and longest streak,
a calendar of reading days, your pace, the next milestone, and a mosaic of all 1,189 chapters
that lights up as you read. You can open any book and tick chapters off by hand, for reading you
did elsewhere.

**The journal.** Write reflections, prayers or notes, tied to a passage or not. You can type, or
use voice typing where the browser supports speech recognition (Chrome, Edge, Safari), and mix the
two freely. A rotating prompt helps when the page is blank, drafts are kept automatically, entries
can carry a mood and tags, and the journal can be searched, filtered and exported as Markdown or
plain text.

**Search.** Smart search combines three things: a topical index (type a feeling or a theme such
as "anxiety" or "forgiveness"), word matching in the translation you are reading, and a small
on-device language model that finds verses by meaning. Other modes match all words, any word, or
an exact phrase. In brief:

| You type | It means |
| --- | --- |
| `peace in anxiety` | verses on that topic or with those words |
| `"love your enemies"` | the exact phrase |
| `love -money` | leave out verses with a word |
| `joy OR gladness` | either word |
| `redeem*` | any word starting with this |
| `shepherd in:psalms`, `covenant in:nt` | only in a book, or in one Testament |
| `John 3:16`, `Ps 23` | go straight to a passage |

Results can be filtered and sorted, opened in the reader, copied, reflected on or treasured.
Treasured verses live under Bible → Treasury.

**Reminders.** A daily reminder at a time you choose, with an optional evening nudge (8:30 pm,
only if the reading is still waiting). Reminders reach you through up to three layers, and a day
never gets two:

1. *In the app* — a timer while Selah is open or in the background, on every platform.
2. *Periodic Background Sync* — where the browser offers it (Chrome and Edge on Android, for an
   installed app), the device can wake Selah once a day even when it is closed. The browser
   decides the exact timing.
3. *Push* — when the reminder service is switched on for your deployment (see below), a server
   sends a Web Push notification at your chosen time, even when the app is closed. This works in
   Chrome, Edge and Firefox on desktop and Android, and in Safari on macOS.

On iPhone and iPad, notifications only work after you add Selah to the Home Screen (Share → Add
to Home Screen) and open it from there; Safari in a normal tab cannot show them.

**Backdrops.** Behind every screen is a slowly moving painted landscape: Dawn, Day, Dusk or Night,
or Auto to follow the time of day. It is drawn with WebGL, with a painted fallback where WebGL is
not available. Motion follows the system "reduce motion" setting by default and can be set to
full or reduced in Settings, along with film grain and haptics.

**Offline and install.** Selah is a Progressive Web App. After the first visit the app and the
Berean Standard Bible work offline; the other translations, the topical index, cross references
and the meaning-search model are downloaded the first time they are used and then also work
offline. Use your browser's "Install" or "Add to Home Screen" to keep it like an app.

**Your data.** There is no account and no server-side copy of your journal or progress. Everything
is stored in the browser on this device (IndexedDB). Settings → Your data lets you export a backup
file, import one (merge or replace) and erase everything. Make a backup before clearing browser
data or changing phones. If you switch on push reminders, the server stores only what it needs to
send them: the push subscription, your reminder time and time zone, your first name if you gave
one (for the greeting), today's chapter, your streak and whether today's reading is done.

## Running it

You need Node.js 22 or newer.

```sh
npm install
npm run dev        # development server at http://localhost:5173
npm test           # unit tests (vitest)
npm run build      # type-check, then a production build in dist/
npm run preview    # serve the production build locally
```

The service worker is only active in the production build, so test offline behaviour with
`npm run build` and `npm run preview`.

## Project layout

| Path | What lives there |
| --- | --- |
| `src/app` | the shell: routes, the floating tab bar, page transitions, error boundary |
| `src/ui` | the shared UI kit (buttons, chips, sheets, toasts, segmented controls, page layout) |
| `src/styles` | design tokens and base styles |
| `src/store` | zustand stores for settings, progress, the daily draw, journal and saved verses, persisted to IndexedDB |
| `src/lib` | pure logic: the canon, references, the daily draw, statistics, dates, backups, cross references |
| `src/features/*` | one folder per screen: `today`, `reader`, `journal`, `progress`, `search`, `settings`, `onboarding` |
| `src/search` | the search engine (runs in a web worker): word index, topics, meaning model, ranking |
| `src/scene` | the WebGL backdrop and its painted fallbacks |
| `src/pwa` | service-worker registration and updates |
| `src/notifications` | reminder scheduling across the three delivery layers |
| `src/sw.ts` | the service worker |
| `api` | Vercel serverless functions for push reminders (`api/push/*`, `api/cron/remind`) |
| `scripts` | Python scripts that build the data files; `scripts/dev` holds Playwright helpers for development |
| `public/data` | the Bible texts, topical index, cross references and meaning-search pack |

## Deploying on Vercel

The repository is already connected to Vercel. Every push builds a preview deployment, and
pushes to `main` go to production. Nothing else is needed for the app itself: without the
reminder service, `/api/push/config` simply reports that push is off and Selah uses the other
two reminder layers.

### Switching on closed-app push reminders

1. In the Vercel project, open **Storage → Create → Blob**, create a store with **private**
   access and connect it to the project. This adds `BLOB_READ_WRITE_TOKEN` automatically.
2. Generate a VAPID key pair once:

   ```sh
   npx web-push generate-vapid-keys --json
   ```

   Keep this pair for good: changing it invalidates every existing subscription.
3. In **Settings → Environment Variables** (Production), add:
   - `VAPID_PUBLIC_KEY` — the public key
   - `VAPID_PRIVATE_KEY` — the private key (secret)
   - `VAPID_SUBJECT` — a contact, either `mailto:you@example.com` or an `https://` URL
   - `CRON_SECRET` — a random string of 16 or more characters, for example from
     `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
4. Redeploy. In the app, Settings → Reminders will now offer reminders when the app is closed.

`.env.example` documents the same variables. Never commit real values.

**About timing on the Hobby plan.** `vercel.json` registers 24 daily cron jobs, one for each hour
of the day, which together call `/api/cron/remind` hourly. On the Hobby plan Vercel runs each
daily cron at some point within its hour rather than on the minute, so a reminder arrives within
about an hour or two of the time you chose. On a Pro plan the timing is tighter.

## Regenerating the data

The files in `public/data` (and `src/data/verse-counts.json`) are generated by the scripts in
`scripts/`. Each script explains its source and usage at the top.

| Script | Builds |
| --- | --- |
| `scripts/build-bsb.py path/to/bsb.txt` | `public/data/bible/bsb.json` and `src/data/verse-counts.json` from bereanbible.com's `bsb.txt` |
| `scripts/build-translations.py` | `kjv.json` and `web.json` from eBible.org |
| `scripts/build-topics.py` | `public/data/topics.json` from OpenBible.info's topical data |
| `scripts/build-xrefs.py` | `public/data/xrefs.bin` from OpenBible.info's cross references |
| `scripts/build-semantic.py` | `public/data/semantic/*` from the potion-base-8M model (add `--fixtures` to refresh the test fixtures) |

## Credits and licences

- **Berean Standard Bible** — public domain, [bereanbible.com](https://bereanbible.com).
- **King James Version** — public domain.
- **World English Bible** — public domain, from [eBible.org](https://ebible.org).
- **Topical index and cross references** — [OpenBible.info](https://www.openbible.info),
  Creative Commons Attribution (CC-BY).
- **Meaning search** — the potion-base-8M model by [Minish Lab](https://huggingface.co/minishlab/potion-base-8M), MIT licence.
- **Typefaces** — Cormorant, Newsreader and DM Sans, SIL Open Font License.

The NIV, ESV, NLT and most other modern translations are under copyright and cannot be bundled in
an app like this without a licence from their publishers, which is why Selah ships only
public-domain texts.
