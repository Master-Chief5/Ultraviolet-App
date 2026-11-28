/**
 * A small, principled map from modern words people type to the vocabulary the Bible actually uses
 * ("anxiety" → anxious/worry, "lonely" → alone/forsaken). Applied only in smart mode, with a lower
 * weight than the typed word, and only for typed words (not phrases or wildcards).
 *
 * Keys and values are plain words; both are stemmed at load so every inflection matches.
 */
import { stem } from './text';

const RAW: Record<string, string[]> = {
  anxiety: ['anxious', 'worry', 'troubled'],
  anxious: ['anxiety', 'worry'],
  worry: ['anxious', 'anxiety'],
  stress: ['anxious', 'troubled', 'distress', 'burden'],
  stressed: ['anxious', 'troubled', 'distress', 'burden'],
  depressed: ['downcast', 'despair', 'sorrow', 'brokenhearted'],
  depression: ['downcast', 'despair', 'sorrow', 'brokenhearted'],
  lonely: ['alone', 'forsaken', 'desolate', 'lonely'],
  loneliness: ['alone', 'forsaken', 'desolate', 'lonely'],
  sad: ['sorrow', 'grief', 'mourn', 'weep'],
  sadness: ['sorrow', 'grief', 'mourn', 'weep'],
  grief: ['mourn', 'sorrow', 'weep'],
  grieving: ['mourn', 'sorrow', 'weep'],
  happy: ['joy', 'glad', 'rejoice'],
  happiness: ['joy', 'glad', 'rejoice'],
  scared: ['afraid', 'fear', 'dread'],
  afraid: ['fear'],
  angry: ['anger', 'wrath'],
  greed: ['greedy', 'covet', 'covetous'],
  money: ['silver', 'wealth', 'riches'],
  rich: ['riches', 'wealth'],
  die: ['death', 'dead'],
  death: ['die', 'dead', 'resurrection'],
  afterlife: ['resurrection', 'eternal', 'heaven'],
  kids: ['children'],
  parenting: ['children', 'train', 'discipline'],
  parents: ['children', 'father', 'mother'],
  purpose: ['plan', 'calling'],
  future: ['tomorrow', 'hope', 'plans'],
  hurt: ['wound', 'wronged', 'harm'],
  sick: ['ill', 'disease', 'heal'],
  illness: ['sick', 'disease', 'heal'],
  tired: ['weary', 'faint', 'rest'],
  exhausted: ['weary', 'faint', 'rest'],
  burnout: ['weary', 'faint', 'rest'],
  courage: ['courageous', 'strong'],
  temptation: ['tempt', 'tempted'],
  pride: ['proud', 'arrogant', 'haughty'],
  jealousy: ['envy', 'jealous', 'covet'],
  patience: ['patient', 'endure', 'wait'],
  guilt: ['guilty', 'shame', 'condemnation'],
  friendship: ['friend', 'friends'],
  addiction: ['slave', 'mastered', 'enslaved'],
  thankful: ['thanks', 'thanksgiving', 'grateful'],
  gratitude: ['thanks', 'thanksgiving', 'grateful'],
  generosity: ['generous', 'give', 'cheerful'],
  honesty: ['truth', 'honest', 'lying'],
  failure: ['fall', 'stumble', 'weak'],
};

const MAP = new Map<string, string[]>();
for (const [k, vs] of Object.entries(RAW)) {
  const ks = stem(k);
  const set = new Set(MAP.get(ks) ?? []);
  for (const v of vs) {
    const s = stem(v);
    if (s !== ks) set.add(s);
  }
  MAP.set(ks, [...set]);
}

/** Expansion stems for a query stem (empty when none). */
export function expansionsFor(queryStem: string): string[] {
  return MAP.get(queryStem) ?? [];
}

/** The raw modern→biblical table (for display/help). */
export const EXPANSIONS: Readonly<Record<string, readonly string[]>> = RAW;
