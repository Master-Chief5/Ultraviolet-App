/**
 * Curated discovery chips. `query` is what runs; each was checked against the real index
 * (topics + words + meaning) to return strong, on-topic results (e.g. "anxious" → anxiety, which
 * has the richer crowd-voted topic; "tempted" → temptation).
 */
export interface DiscoveryChip {
  label: string;
  query: string;
}

export interface DiscoveryGroup {
  id: string;
  title: string;
  chips: DiscoveryChip[];
}

const c = (label: string, query = label): DiscoveryChip => ({ label, query });

export const DISCOVERY: readonly DiscoveryGroup[] = [
  {
    id: 'feel',
    title: 'When you feel…',
    chips: [
      c('anxious', 'anxiety'),
      c('afraid'),
      c('lonely'),
      c('weary'),
      c('grieving', 'grief'),
      c('angry', 'anger'),
      c('tempted', 'temptation'),
      c('ashamed', 'shame'),
      c('thankful'),
      c('joyful', 'joy'),
    ],
  },
  {
    id: 'life',
    title: 'Life',
    chips: [
      c('marriage'),
      c('parenting'),
      c('friendship'),
      c('work'),
      c('money'),
      c('decisions', 'making decisions'),
      c('suffering'),
      c('forgiveness'),
    ],
  },
  {
    id: 'faith',
    title: 'Faith',
    chips: [
      c('prayer'),
      c('grace'),
      c('faith'),
      c('hope'),
      c('salvation'),
      c('the Holy Spirit', 'the holy spirit'),
      c('wisdom'),
      c('heaven'),
    ],
  },
];

/** Rotating examples for the search field. */
export const EXAMPLES: readonly string[] = [
  'anxiety',
  'how do I forgive someone',
  'love your enemies',
  'John 3:16',
  'hope in:psalms',
  'peace when I cannot sleep',
  '"be still"',
  'strength in:nt',
];

export const MODE_INFO = {
  smart: { label: 'Smart', short: 'Smart', blurb: 'Topics, words and meaning together. Best for feelings and questions.' },
  all: { label: 'All words', short: 'All', blurb: 'Verses that contain every word you typed.' },
  any: { label: 'Any word', short: 'Any', blurb: 'Verses with any of your words; more matches rank higher.' },
  phrase: { label: 'Exact phrase', short: 'Phrase', blurb: 'Your words together, in this exact order.' },
} as const;
