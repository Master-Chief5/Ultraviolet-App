/** Reading: translation (with download state) and the reader's typography, with a live sample. */
import { useEffect, useState } from 'react';
import { ListOrdered } from 'lucide-react';
import { READER_SCALE_MAX, READER_SCALE_MIN, useSettings } from '@/store';
import { TRANSLATIONS, getLoadedTranslation, loadTranslation, verseText, type TranslationId } from '@/lib/bible';
import { RowItem, Segmented, Switch } from '@/ui';
import { Block, ChoiceList, ICON, Section } from './parts';

type Availability = 'unknown' | 'loading' | 'ready' | 'error';

/** Psalm 46:10, as a fallback before the translation has loaded. */
const SAMPLE_FALLBACK: Record<TranslationId, string> = {
  bsb: 'Be still and know that I am God; I will be exalted among the nations, I will be exalted over all the earth.',
  kjv: 'Be still, and know that I am God: I will be exalted among the heathen, I will be exalted in the earth.',
  web: 'Be still, and know that I am God. I will be exalted among the nations. I will be exalted in the earth.',
};
const PSALMS_INDEX = 18;

async function isCached(id: TranslationId): Promise<boolean> {
  if (getLoadedTranslation(id)) return true;
  try {
    if (typeof caches === 'undefined') return false;
    return Boolean(await caches.match(`/data/bible/${id}.json`));
  } catch {
    return false;
  }
}

function useAvailability(): [Record<TranslationId, Availability>, (id: TranslationId) => void] {
  const [state, setState] = useState<Record<TranslationId, Availability>>({ bsb: 'unknown', kjv: 'unknown', web: 'unknown' });
  useEffect(() => {
    let alive = true;
    for (const t of TRANSLATIONS) {
      void isCached(t.id).then((ok) => alive && ok && setState((s) => ({ ...s, [t.id]: 'ready' })));
    }
    return () => {
      alive = false;
    };
  }, []);
  const load = (id: TranslationId) => {
    setState((s) => (s[id] === 'ready' ? s : { ...s, [id]: 'loading' }));
    loadTranslation(id).then(
      () => setState((s) => ({ ...s, [id]: 'ready' })),
      () => setState((s) => ({ ...s, [id]: 'error' })),
    );
  };
  return [state, load];
}

const STATUS_TEXT: Record<Availability, string> = {
  unknown: 'Downloads when chosen',
  loading: 'Downloading…',
  ready: 'Ready offline',
  error: 'Could not download — choose again to retry',
};

export function ReadingSection() {
  const translation = useSettings((s) => s.translation);
  const scale = useSettings((s) => s.readerScale);
  const leading = useSettings((s) => s.readerLeading);
  const font = useSettings((s) => s.readerFont);
  const verseNumbers = useSettings((s) => s.verseNumbers);
  const update = useSettings((s) => s.update);
  const [availability, load] = useAvailability();

  // Make sure the chosen translation is (or becomes) available offline.
  useEffect(() => {
    load(translation);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translation]);

  const data = availability[translation] === 'ready' ? getLoadedTranslation(translation) : undefined;
  const sample = (data && verseText(data, PSALMS_INDEX, 46, 10)) || SAMPLE_FALLBACK[translation];
  const leadingKey = leading < 1.65 ? 'compact' : leading > 1.9 ? 'airy' : 'comfortable';

  return (
    <Section id="reading" title="Reading">
      <Block label="Translation">
        <ChoiceList
          label="Translation"
          value={translation}
          onChange={(id) => update({ translation: id })}
          options={TRANSLATIONS.map((t) => ({
            value: t.id,
            title: (
              <>
                {t.name} <span className="faint">· {t.abbr}</span>
              </>
            ),
            description: t.blurb,
            trailing: (
              <span className={`settings-avail settings-avail--${availability[t.id]}`} aria-live={t.id === translation ? 'polite' : undefined}>
                {STATUS_TEXT[availability[t.id]]}
              </span>
            ),
          }))}
        />
      </Block>

      <Block className="settings-sample-wrap">
        <figure className="settings-sample" aria-label="Sample of your reading text">
          <blockquote className="scripture settings-sample__text">
            {verseNumbers && <sup className="settings-sample__num">10</sup>}
            {sample}
          </blockquote>
          <figcaption className="ui-caption faint">Psalm 46:10 · {translation.toUpperCase()}</figcaption>
        </figure>
      </Block>

      <Block label={<label htmlFor="settings-scale">Text size</label>} hint={<span className="tabular">{Math.round(scale * 100)}%</span>}>
        <input
          id="settings-scale"
          type="range"
          className="settings-range"
          min={READER_SCALE_MIN}
          max={READER_SCALE_MAX}
          step={0.05}
          value={scale}
          aria-valuetext={`${Math.round(scale * 100)} percent`}
          onChange={(e) => update({ readerScale: Number(e.target.value) })}
        />
      </Block>

      <Block label="Line spacing">
        <Segmented
          label="Line spacing"
          block
          value={leadingKey}
          onChange={(v) => update({ readerLeading: v === 'compact' ? 1.55 : v === 'airy' ? 2 : 1.75 })}
          options={[
            { value: 'compact', label: 'Compact' },
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'airy', label: 'Airy' },
          ]}
        />
      </Block>

      <Block label="Typeface">
        <Segmented
          label="Typeface"
          block
          value={font}
          onChange={(v) => update({ readerFont: v })}
          options={[
            { value: 'serif', label: <span className="settings-font--serif">Serif</span> },
            { value: 'sans', label: <span className="settings-font--sans">Sans</span> },
          ]}
        />
      </Block>

      <RowItem
        icon={<ListOrdered {...ICON} />}
        title="Verse numbers"
        description="Small numbers at the start of each verse"
        trailing={<Switch checked={verseNumbers} onChange={(v) => update({ verseNumbers: v })} label="Verse numbers" />}
      />
    </Section>
  );
}
