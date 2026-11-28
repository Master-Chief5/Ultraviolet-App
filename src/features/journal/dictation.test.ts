import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DictationController,
  describeError,
  formatElapsed,
  trimRepeat,
  type DictationSnapshot,
  type RecognitionResultLike,
  type RecognizerLike,
} from './dictation';

class FakeRecognizer implements RecognizerLike {
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onresult:
    ((e: { resultIndex?: number; results: ArrayLike<RecognitionResultLike> }) => void) | null =
    null;
  onspeechstart: (() => void) | null = null;
  started = false;
  aborted = false;
  results: RecognitionResultLike[] = [];
  start() {
    this.started = true;
    queueMicrotask(() => this.onstart?.());
  }
  stop() {
    queueMicrotask(() => this.onend?.());
  }
  abort() {
    this.aborted = true;
  }
  say(text: string, isFinal: boolean) {
    const r: RecognitionResultLike = { isFinal, 0: { transcript: text } };
    const last = this.results[this.results.length - 1];
    if (last && !last.isFinal) this.results[this.results.length - 1] = r;
    else this.results.push(r);
    this.onresult?.({ resultIndex: this.results.length - 1, results: this.results });
  }
  error(code: string) {
    this.onerror?.({ error: code });
  }
  end() {
    this.onend?.();
  }
}

function setup(opts: { supported?: boolean } = {}) {
  const recs: FakeRecognizer[] = [];
  const finals: string[] = [];
  const snaps: DictationSnapshot[] = [];
  const c = new DictationController({
    createRecognizer:
      opts.supported === false
        ? undefined
        : () => {
            const r = new FakeRecognizer();
            recs.push(r);
            return r;
          },
    lang: () => 'en-GB',
    onFinal: (t) => finals.push(t),
    onChange: (s) => snaps.push(s),
  });
  const last = () => snaps[snaps.length - 1];
  return { c, recs, finals, snaps, last };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('DictationController', () => {
  it('reports unsupported browsers', () => {
    const { c, last } = setup({ supported: false });
    expect(c.supported).toBe(false);
    c.start();
    expect(last()).toMatchObject({ status: 'error', error: 'unsupported' });
  });

  it('configures, listens, shows interim and commits finals once', async () => {
    const { c, recs, finals, last } = setup();
    c.start();
    expect(last().status).toBe('requesting');
    await flush();
    const r = recs[0];
    expect(r).toMatchObject({ lang: 'en-GB', continuous: true, interimResults: true });
    expect(last().status).toBe('listening');
    r.say('the lord is', false);
    expect(last().interim).toBe('the lord is');
    r.say('the lord is my shepherd', true);
    expect(finals).toEqual(['the lord is my shepherd']);
    expect(last().interim).toBe('');
    // the engine repeats the whole result list on the next event: nothing doubles
    r.say('I shall', false);
    expect(finals).toEqual(['the lord is my shepherd']);
    expect(last().interim).toBe('I shall');
  });

  it('restarts after the engine stops on its own, keeping unsettled words once', async () => {
    const { c, recs, finals, last } = setup();
    c.start();
    await flush();
    recs[0].say('grace upon', false);
    vi.advanceTimersByTime(3000);
    recs[0].end();
    expect(finals).toEqual(['grace upon']);
    await vi.advanceTimersByTimeAsync(300);
    expect(recs).toHaveLength(2);
    expect(last().status).toBe('listening');
    recs[1].say('grace', true);
    expect(finals).toEqual(['grace upon', 'grace']);
  });

  it('backs off and pauses when the engine keeps failing instantly', async () => {
    const { c, recs, last } = setup();
    c.start();
    await flush();
    for (let i = 0; i < 10 && last().status !== 'paused'; i++) {
      const count = recs.length;
      recs[count - 1].end();
      // end each new session the moment it starts
      for (let t = 0; t < 60 && recs.length === count && last().status !== 'paused'; t++)
        await vi.advanceTimersByTimeAsync(100);
    }
    expect(last()).toMatchObject({ status: 'paused', pause: 'stalled' });
    expect(recs.length).toBeLessThanOrEqual(6);
  });

  it('pauses after repeated silence', async () => {
    const { c, recs, last } = setup();
    c.start();
    await flush();
    for (let i = 0; i < 8 && last().status !== 'paused'; i++) {
      const r = recs[recs.length - 1];
      r.error('no-speech');
      r.end();
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(last()).toMatchObject({ status: 'paused', pause: 'silence' });
  });

  it.each(['not-allowed', 'audio-capture', 'network'])(
    'turns %s into an error and stops',
    async (code) => {
      const { c, recs, last } = setup();
      c.start();
      await flush();
      recs[0].error(code);
      recs[0].end();
      await vi.advanceTimersByTimeAsync(2000);
      expect(last()).toMatchObject({ status: 'error', error: code });
      expect(recs).toHaveLength(1);
    },
  );

  it('treats an engine abort as a pause', async () => {
    const { c, recs, last } = setup();
    c.start();
    await flush();
    recs[0].error('aborted');
    recs[0].end();
    expect(last()).toMatchObject({ status: 'paused', pause: 'interrupted' });
  });

  it('stop delivers late words and does not restart', async () => {
    const { c, recs, finals, last } = setup();
    c.start();
    await flush();
    recs[0].say('amen', false);
    c.stop();
    expect(last().status).toBe('idle');
    await flush();
    expect(finals).toEqual(['amen']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(recs).toHaveLength(1);
  });

  it('cancel and dispose release the microphone', async () => {
    const { c, recs, finals } = setup();
    c.start();
    await flush();
    recs[0].say('kept', false);
    c.cancel(true);
    expect(recs[0].aborted).toBe(true);
    expect(finals).toEqual(['kept']);
    c.start();
    await flush();
    c.dispose();
    expect(recs[1].aborted).toBe(true);
    c.start();
    expect(recs).toHaveLength(2);
  });

  it('suspends to a pause when the page is hidden', async () => {
    const { c, last } = setup();
    c.start();
    await flush();
    c.suspend();
    expect(last()).toMatchObject({ status: 'paused', pause: 'away' });
  });
});

describe('helpers', () => {
  it('trims android repeats', () => {
    expect(trimRepeat(['hello'], 'hello how are you')).toBe('how are you');
    expect(trimRepeat(['hello'], 'goodbye')).toBe('goodbye');
    expect(trimRepeat([], 'x')).toBe('x');
  });
  it('explains errors with an action', () => {
    expect(describeError('unsupported').action).toBe('keyboard');
    expect(describeError('network').message).toMatch(/connect/);
    expect(describeError('not-allowed', { ios: true }).message).toMatch(/Settings/);
  });
  it('formats elapsed time', () => {
    expect(formatElapsed(7000)).toBe('0:07');
    expect(formatElapsed(760000)).toBe('12:40');
  });
});
