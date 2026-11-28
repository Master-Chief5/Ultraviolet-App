import { Check } from 'lucide-react';
import { TRANSLATIONS, type TranslationId } from '@/lib/bible';
import { READER_SCALE_MAX, READER_SCALE_MIN, useSettings } from '@/store';
import { Segmented, Sheet, Switch, cx } from '@/ui';

/** "Aa" — reader typography. Every control writes straight to settings; the shell maps them to CSS vars. */
export function TextSettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const scale = useSettings((s) => s.readerScale);
  const leading = useSettings((s) => s.readerLeading);
  const font = useSettings((s) => s.readerFont);
  const verseNumbers = useSettings((s) => s.verseNumbers);
  const update = useSettings((s) => s.update);

  return (
    <Sheet open={open} onClose={onClose} title="Text" width={520}>
      <div className="stack reader-textset">
        <p className="scripture reader-textset__preview" aria-hidden>
          {verseNumbers && <sup className="reader-vnum">1</sup>}
          The Lord is my shepherd; I shall not want. He makes me lie down in green pastures.
        </p>

        <label className="reader-textset__row">
          <span className="ui-label">Size</span>
          <input
            type="range"
            className="reader-range"
            min={READER_SCALE_MIN}
            max={READER_SCALE_MAX}
            step={0.05}
            value={scale}
            aria-valuetext={`${Math.round(scale * 100)}%`}
            onChange={(e) => update({ readerScale: Number(e.target.value) })}
            data-autofocus
          />
          <span className="tabular ui-caption muted reader-textset__val">{Math.round(scale * 100)}%</span>
        </label>

        <label className="reader-textset__row">
          <span className="ui-label">Spacing</span>
          <input
            type="range"
            className="reader-range"
            min={1.5}
            max={2.1}
            step={0.05}
            value={leading}
            aria-valuetext={leading.toFixed(2)}
            onChange={(e) => update({ readerLeading: Number(e.target.value) })}
          />
          <span className="tabular ui-caption muted reader-textset__val">{leading.toFixed(2)}</span>
        </label>

        <div className="reader-textset__row">
          <span className="ui-label">Typeface</span>
          <Segmented
            label="Typeface"
            value={font}
            onChange={(v) => update({ readerFont: v })}
            options={[
              { value: 'serif', label: 'Serif' },
              { value: 'sans', label: 'Sans' },
            ]}
          />
        </div>

        <div className="reader-textset__row">
          <span className="ui-label" id="reader-vn-label">
            Verse numbers
          </span>
          <Switch label="Verse numbers" checked={verseNumbers} onChange={(v) => update({ verseNumbers: v })} />
        </div>
      </div>
    </Sheet>
  );
}

export function TranslationSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const translation = useSettings((s) => s.translation);
  const update = useSettings((s) => s.update);
  const pick = (id: TranslationId) => {
    update({ translation: id });
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Translation" width={480}>
      <ul className="reader-tlist" role="list">
        {TRANSLATIONS.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              className={cx('reader-tlist__item', t.id === translation && 'is-current')}
              aria-pressed={t.id === translation}
              onClick={() => pick(t.id)}
              data-autofocus={t.id === translation ? true : undefined}
            >
              <span className="reader-tlist__abbr">{t.abbr}</span>
              <span className="grow">
                <span className="ui-title" style={{ display: 'block' }}>
                  {t.name}
                </span>
                <span className="ui-caption muted">{t.blurb}</span>
              </span>
              {t.id === translation && <Check aria-hidden size={18} strokeWidth={1.8} className="accent" />}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
