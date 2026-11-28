/**
 * Printed evaluation for humans/reviewers: ~40 natural-language topical queries against the full
 * hybrid engine (BSB + topics + xrefs + semantic). Assertions are deliberately loose.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type SearchEngine } from './engine';
import { now } from './lexical';
import { readSemantic, readTopics, readTranslation, readXrefs } from './__fixtures__/data';

const QUERIES = [
  'anxiety', 'feeling lonely', 'loneliness', 'fear of the future', 'how to forgive someone who hurt me',
  'what happens after we die', 'raising children', 'money and greed', 'purpose of my life', 'depression',
  'grief after losing a loved one', 'god is my strength', 'patience in suffering', 'marriage', 'anger',
  'temptation', 'pride and humility', 'trusting god when life is hard', 'peace', 'hope',
  'love your neighbor', 'gratitude', 'healing from sickness', 'courage', 'wisdom for decisions',
  'jealousy', 'work and laziness', 'friendship', 'salvation by grace', 'the holy spirit',
  'prayer', 'gossip', 'lust', 'sleep and rest', 'tired and weary', 'feeling like a failure',
  'god loves me', 'justice for the poor', 'creation of the world', 'end times',
];

describe('evaluation (printed)', () => {
  let engine: SearchEngine;
  let buildMs = 0;
  let attachMs = 0;

  beforeAll(() => {
    const bsb = readTranslation('bsb');
    const heap0 = process.memoryUsage().heapUsed;
    const t0 = now();
    engine = createEngine({ translation: bsb });
    buildMs = now() - t0;
    const heap1 = process.memoryUsage().heapUsed;
    const t1 = now();
    engine.attach({ topics: readTopics(), xrefs: readXrefs(), semantic: readSemantic() });
    attachMs = now() - t1;
    console.log(
      `index build ${buildMs.toFixed(0)} ms, ~${((heap1 - heap0) / 1e6).toFixed(0)} MB heap; attach layers ${attachMs.toFixed(0)} ms; ` +
        `${engine.stats().vocabularySize} words, ${engine.stats().wordCount} tokens`,
    );
  });

  it('runs every query and prints the top 5', () => {
    const lines: string[] = [];
    const times: number[] = [];
    for (const query of QUERIES) {
      const t0 = now();
      const res = engine.search({ query, limit: 5 });
      const ms = now() - t0;
      times.push(ms);
      expect(res.kind).toBe('search');
      expect(res.hits.length).toBeGreaterThan(0);
      const topics = res.topics.slice(0, 3).map((t) => `${t.name}(${t.confidence.toFixed(2)})`).join(', ');
      lines.push(`\n▶ ${query}   [${ms.toFixed(1)} ms; total ${res.total}; topics: ${topics || '—'}]`);
      for (const h of res.hits) {
        const src = h.sources.map((s) => s[0].toUpperCase()).join('');
        lines.push(`   ${h.score.toFixed(2)} ${src.padEnd(3)} ${h.ref.padEnd(24)} ${h.text.slice(0, 90)}`);
      }
    }
    times.sort((a, b) => a - b);
    lines.push(`\nquery time median ${times[times.length >> 1].toFixed(1)} ms, max ${times[times.length - 1].toFixed(1)} ms`);
    console.log(lines.join('\n'));
    expect(times[times.length >> 1]).toBeLessThan(200);
  });
});
