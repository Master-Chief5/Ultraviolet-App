import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, BookOpen, Bookmark, Hash, Search, Sparkles, X, type LucideIcon } from 'lucide-react';
import { EASE_OUT, MotionGlass, cx } from '@/ui';
import type { SearchClient } from '@/search/client';
import type { Suggestion, SuggestionKind, TranslationId } from '@/search/types';
import { EXAMPLES } from './lib/discovery';

const KIND_ICON: Record<SuggestionKind, LucideIcon> = { reference: BookOpen, book: Bookmark, topic: Sparkles, word: Hash };
const KIND_LABEL: Record<SuggestionKind, string> = { reference: 'Passage', book: 'Book', topic: 'Topic', word: 'Word' };

export interface SearchFieldHandle {
  focus: () => void;
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** Enter / submit button: run now */
  onSubmit: (v: string) => void;
  /** A suggestion was chosen */
  onPick: (s: Suggestion) => void;
  client: SearchClient;
  translation: TranslationId;
  autoFocus?: boolean;
  reducedMotion: boolean;
}

export const SearchField = forwardRef<SearchFieldHandle, Props>(function SearchField(
  { value, onChange, onSubmit, onPick, client, translation, autoFocus, reducedMotion },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [example, setExample] = useState(0);
  const [focused, setFocused] = useState(false);
  const typedRef = useRef(false);
  const reqRef = useRef(0);

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // rotating example placeholder (only while empty)
  useEffect(() => {
    if (value) return;
    const t = window.setInterval(() => setExample((i) => (i + 1) % EXAMPLES.length), 3400);
    return () => window.clearInterval(t);
  }, [value]);

  // suggestions while the user types (latest wins)
  useEffect(() => {
    const prefix = value.trim();
    if (!typedRef.current || prefix.length < 2) {
      setItems([]);
      return;
    }
    const id = ++reqRef.current;
    const t = window.setTimeout(() => {
      client.suggest(prefix, { limit: 8, translation }).then(
        (list) => {
          if (id !== reqRef.current) return;
          setItems(list.filter((s) => s.value.toLowerCase() !== prefix.toLowerCase() || s.kind === 'topic'));
          setActive(-1);
        },
        () => id === reqRef.current && setItems([]),
      );
    }, 110);
    return () => window.clearTimeout(t);
  }, [value, client, translation]);

  const showList = open && focused && items.length > 0;

  const pick = (s: Suggestion) => {
    typedRef.current = false;
    setOpen(false);
    setItems([]);
    onPick(s);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (showList && active >= 0 && items[active]) pick(items[active]);
      else {
        typedRef.current = false;
        setOpen(false);
        onSubmit(value);
      }
    } else if (e.key === 'Escape') {
      if (showList) {
        e.preventDefault();
        setOpen(false);
        setActive(-1);
      } else if (value) {
        e.preventDefault();
        onChange('');
      }
    }
  };

  return (
    <div className="search-field">
      <MotionGlass
        as="form"
        role="search"
        tone="strong"
        sheen
        className={cx('search-field__box', focused && 'search-field__box--focus')}
        layout={reducedMotion ? false : 'position'}
        transition={{ duration: 0.6, ease: EASE_OUT }}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit(value);
        }}
      >
        <Search className="search-field__icon" size={22} strokeWidth={1.7} aria-hidden />
        <div className="search-field__inputwrap">
          <input
            ref={inputRef}
            className="search-field__input"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            role="combobox"
            aria-label="Search the Bible"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
            value={value}
            maxLength={200}
            onChange={(e) => {
              typedRef.current = true;
              setOpen(true);
              onChange(e.target.value);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setActive(-1);
            }}
          />
          {!value && (
            <span className="search-field__placeholder" aria-hidden>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={example}
                  initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.45, ease: EASE_OUT }}
                >
                  Try “{EXAMPLES[example]}”
                </motion.span>
              </AnimatePresence>
            </span>
          )}
        </div>
        {value && (
          <button
            type="button"
            className="search-field__clear"
            aria-label="Clear search"
            onClick={() => {
              onChange('');
              setItems([]);
              inputRef.current?.focus();
            }}
          >
            <X size={18} strokeWidth={1.8} aria-hidden />
          </button>
        )}
        <button type="submit" className="search-field__go" aria-label="Search">
          <ArrowRight size={20} strokeWidth={1.8} aria-hidden />
        </button>
      </MotionGlass>

      <ul
        id={listId}
        role="listbox"
        aria-label="Suggestions"
        className={cx('search-suggest glass glass--strong', showList && 'search-suggest--open')}
        hidden={!showList}
      >
        {items.map((s, i) => {
          const Icon = KIND_ICON[s.kind];
          return (
            <li
              key={`${s.kind}-${s.value}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cx('search-suggest__item', i === active && 'search-suggest__item--active')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(s)}
              onMouseEnter={() => setActive(i)}
            >
              <Icon className="search-suggest__icon" size={16} strokeWidth={1.7} aria-hidden />
              <span className="search-suggest__label truncate">{s.label}</span>
              <span className="search-suggest__kind">
                {KIND_LABEL[s.kind]}
                {s.kind === 'topic' && s.size ? ` · ${s.size}` : ''}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
});
