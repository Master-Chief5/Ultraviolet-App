/** Settings — calm, grouped, every section reachable by hash (to.settings('reminders')). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Languages, Sparkles, UserRound } from 'lucide-react';
import { useDaily, useProgress, useSettings } from '@/store';
import { LENGTHS, SCOPES, unreadInScope } from '@/lib/daily';
import { Page, PageSection, RowItem, Switch } from '@/ui';
import { version } from '../../../package.json';
import { AtmosphereSection } from './Atmosphere';
import { DataSection } from './DataSection';
import { ReadingSection } from './Reading';
import { RemindersSection } from './Reminders';
import { SyncSection } from './SyncSection';
import { Block, ChoiceList, ICON, Section } from './parts';
import './settings.css';

const NAV = [
  { id: 'you', label: 'You' },
  { id: 'sync', label: 'Account & sync' },
  { id: 'daily', label: 'Daily reading' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'reading', label: 'Reading' },
  { id: 'atmosphere', label: 'Atmosphere' },
  { id: 'search', label: 'Search' },
  { id: 'voice', label: 'Voice' },
  { id: 'data', label: 'Your data' },
  { id: 'about', label: 'About' },
];

/** BCP-47 dictation languages offered (the browser may support more). */
export const SPEECH_LANGS: Array<{ code: string; name: string }> = [
  { code: '', name: 'Device default' },
  { code: 'en-US', name: 'English (United States)' },
  { code: 'en-GB', name: 'English (United Kingdom)' },
  { code: 'en-AU', name: 'English (Australia)' },
  { code: 'en-IN', name: 'English (India)' },
  { code: 'en-NG', name: 'English (Nigeria)' },
  { code: 'es-ES', name: 'Español (España)' },
  { code: 'es-MX', name: 'Español (México)' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'pt-PT', name: 'Português (Portugal)' },
  { code: 'fr-FR', name: 'Français' },
  { code: 'de-DE', name: 'Deutsch' },
  { code: 'it-IT', name: 'Italiano' },
  { code: 'nl-NL', name: 'Nederlands' },
  { code: 'pl-PL', name: 'Polski' },
  { code: 'ro-RO', name: 'Română' },
  { code: 'uk-UA', name: 'Українська' },
  { code: 'ru-RU', name: 'Русский' },
  { code: 'sw-KE', name: 'Kiswahili' },
  { code: 'fil-PH', name: 'Filipino' },
  { code: 'ko-KR', name: '한국어' },
  { code: 'zh-CN', name: '中文 (简体)' },
  { code: 'ja-JP', name: '日本語' },
  { code: 'hi-IN', name: 'हिन्दी' },
];

/** Scroll to the section named in the URL hash once the page has settled in. */
function useHashScroll(): void {
  const { hash } = useLocation();
  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (!id) return;
    const go = () => document.getElementById(id)?.scrollIntoView({ block: 'start' });
    const timers = [window.setTimeout(go, 80), window.setTimeout(go, 520)];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [hash]);
}

function NameRow() {
  const name = useSettings((s) => s.name);
  const update = useSettings((s) => s.update);
  const [draft, setDraft] = useState(name);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => setDraft(name), [name]);
  const commit = (value: string) => {
    window.clearTimeout(timer.current);
    const clean = value.trim().slice(0, 40);
    if (clean !== useSettings.getState().name) update({ name: clean });
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <Block label={<label htmlFor="settings-name">Your name</label>} hint="Used only in greetings">
      <div className="settings-name">
        <UserRound {...ICON} aria-hidden className="settings-name__icon" />
        <input
          id="settings-name"
          className="field settings-name__input"
          value={draft}
          maxLength={40}
          autoComplete="given-name"
          placeholder="First name"
          onChange={(e) => {
            const v = e.target.value;
            setDraft(v);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => commit(v), 700);
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </div>
    </Block>
  );
}

function DailySection() {
  const scope = useSettings((s) => s.scope);
  const length = useSettings((s) => s.readingLength);
  const update = useSettings((s) => s.update);
  const setLength = useDaily((s) => s.setLength);
  const read = useProgress((s) => s.read);
  const remaining = useMemo(() => new Map(SCOPES.map((s) => [s.id, unreadInScope(s.id, read)])), [read]);
  const left = remaining.get(scope) ?? 0;
  return (
    <Section
      id="daily"
      title="Daily reading"
      note={
        left === 0
          ? 'You have read every chapter in this pool. Selah will now draw the ones you read longest ago.'
          : `${left.toLocaleString()} unread ${left === 1 ? 'chapter' : 'chapters'} left in this pool. A change applies from your next reading.`
      }
    >
      <Block label="Draw each day’s chapter from">
        <ChoiceList
          label="Daily reading pool"
          value={scope}
          onChange={(v) => update({ scope: v })}
          options={SCOPES.map((s) => ({
            value: s.id,
            title: s.name,
            description: s.blurb,
            trailing: <span className="tabular faint">{(remaining.get(s.id) ?? 0).toLocaleString()} left</span>,
          }))}
        />
      </Block>
      <Block label="Length of each day’s chapter">
        <ChoiceList
          label="Daily reading length"
          value={length}
          onChange={(v) => setLength(v)}
          options={LENGTHS.map((l) => ({ value: l.id, title: l.name, description: l.blurb }))}
        />
      </Block>
    </Section>
  );
}

function SearchSection() {
  const semantic = useSettings((s) => s.semanticSearch);
  const update = useSettings((s) => s.update);
  return (
    <Section id="search" title="Search">
      <RowItem
        icon={<Sparkles {...ICON} />}
        title="Search by meaning"
        description="Finds verses about an idea even when the words differ. A one-time download of about 9 MB, then it works offline."
        trailing={<Switch checked={semantic} onChange={(v) => update({ semanticSearch: v })} label="Search by meaning" />}
      />
    </Section>
  );
}

function VoiceSection() {
  const lang = useSettings((s) => s.speechLang);
  const update = useSettings((s) => s.update);
  const known = SPEECH_LANGS.some((l) => l.code === lang);
  return (
    <Section id="voice" title="Voice" note="Voice typing uses your device’s speech recognition. Some browsers send the audio to their own service.">
      <RowItem
        icon={<Languages {...ICON} />}
        title={<label htmlFor="settings-speech">Dictation language</label>}
        trailing={
          <select id="settings-speech" className="field settings-select" value={lang} onChange={(e) => update({ speechLang: e.target.value })}>
            {!known && <option value={lang}>{lang}</option>}
            {SPEECH_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        }
      />
    </Section>
  );
}

const CREDITS: Array<{ name: string; detail: string; href?: string }> = [
  { name: 'Berean Standard Bible', detail: 'Public domain', href: 'https://bereanbible.com' },
  { name: 'King James Version', detail: 'Public domain' },
  { name: 'World English Bible', detail: 'Public domain · eBible.org', href: 'https://ebible.org' },
  { name: 'Topical index & cross references', detail: '© OpenBible.info · CC BY', href: 'https://www.openbible.info' },
  { name: 'Meaning-search model “potion”', detail: 'Minish Lab · MIT licence', href: 'https://github.com/MinishLab' },
  { name: 'Cormorant, Newsreader, DM Sans', detail: 'SIL Open Font License' },
];

function AboutSection() {
  return (
    <Section id="about" title="About">
      <div className="settings-about">
        <p className="display display--sm settings-about__word">
          <em>Selah</em>
        </p>
        <p className="scripture settings-about__text">
          A word written in the margins of the Psalms. No one is quite sure what it meant — most think it marked a pause: stop, breathe,
          let what was just said sink in. This app is meant to be that.
        </p>
        <p className="ui-caption faint">Version {version} · Works offline · Your data never leaves this device</p>
      </div>
      <ul className="settings-credits" aria-label="Credits and licences">
        {CREDITS.map((c) => (
          <li key={c.name} className="settings-credit">
            <span className="settings-credit__name">
              {c.href ? (
                <a href={c.href} target="_blank" rel="noreferrer noopener">
                  {c.name}
                </a>
              ) : (
                c.name
              )}
            </span>
            <span className="settings-credit__detail">{c.detail}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export default function SettingsPage() {
  useHashScroll();
  return (
    <Page eyebrow="Make it yours" title={<>Settings, <em>quietly</em></>} width="wide" docTitle="Settings" className="settings-page">
      <PageSection as="nav" aria-label="Settings sections" className="settings-nav no-scrollbar">
        {NAV.map((n) => (
          <a key={n.id} href={`#${n.id}`} className="settings-nav__link">
            {n.label}
          </a>
        ))}
      </PageSection>
      <div className="settings-columns">
        <div className="settings-col">
          <Section id="you" title="You">
            <NameRow />
          </Section>
          <SyncSection />
          <DailySection />
          <RemindersSection />
          <SearchSection />
          <VoiceSection />
        </div>
        <div className="settings-col">
          <ReadingSection />
          <AtmosphereSection />
          <DataSection />
          <AboutSection />
        </div>
      </div>
    </Page>
  );
}
