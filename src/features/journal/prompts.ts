/**
 * Gentle writing prompts for the composer, chosen by the kind of entry and whether a passage is
 * in view. Plain, warm, second person; never preachy. Pure — tested in prompts.test.ts.
 */
import type { EntryKind } from '@/store/journal';

const PROMPTS: Record<EntryKind, { passage: string[]; free: string[] }> = {
  reflection: {
    passage: [
      'What word or phrase stayed with you?',
      'What does this show you about God?',
      'What is one thing to carry into today?',
      'Where do you see yourself in this passage?',
      'What surprised you here, or troubled you?',
      'Is there a promise here to hold on to?',
      'What would change if you believed this today?',
      'What question would you like to ask Him about this?',
      'Read it once more, slowly. What do you notice now?',
    ],
    free: [
      'What has God been showing you lately?',
      'Where did you notice Him today?',
      'What are you carrying right now?',
      'What are you grateful for today?',
      'What has been on your heart this week?',
    ],
  },
  prayer: {
    passage: [
      'What do you want to say back to Him?',
      'Pray this passage in your own words.',
      'What do you need to ask for, after reading this?',
      'Is there something here to confess, or to thank Him for?',
      'Who comes to mind as you read this? Pray for them.',
    ],
    free: [
      'What do you want to say to Him?',
      'What are you thankful for today?',
      'Who can you lift up today?',
      'What do you need to lay down?',
      'Where do you need His help right now?',
    ],
  },
  note: {
    passage: [
      'What do you want to remember from this?',
      'A question, a connection, a thought to come back to.',
      'What would you tell a friend about this passage?',
    ],
    free: [
      'What do you want to remember?',
      'A verse, a thought, a question to keep.',
      'Something you heard today that is worth keeping.',
    ],
  },
};

const PLACEHOLDERS: Record<EntryKind, string> = {
  reflection: 'Write what you noticed…',
  prayer: 'Speak to Him plainly…',
  note: 'A thought to keep…',
};

export function promptsFor(kind: EntryKind, hasPassage: boolean): readonly string[] {
  const set = PROMPTS[kind] ?? PROMPTS.reflection;
  return hasPassage ? set.passage : set.free;
}

/** A prompt from the set, avoiding `avoid` (the one showing now) when there is a choice. */
export function pickPrompt(
  kind: EntryKind,
  hasPassage: boolean,
  rand: () => number,
  avoid?: string,
): string {
  const list = promptsFor(kind, hasPassage);
  const pool = list.length > 1 && avoid ? list.filter((p) => p !== avoid) : list;
  const i = Math.min(pool.length - 1, Math.floor(rand() * pool.length));
  return pool[Math.max(0, i)];
}

/** The prompt after `current` in its set (wraps); the first when `current` is not in the set. */
export function nextPrompt(kind: EntryKind, hasPassage: boolean, current?: string): string {
  const list = promptsFor(kind, hasPassage);
  const i = current ? list.indexOf(current) : -1;
  return list[(i + 1) % list.length];
}

export function placeholderFor(kind: EntryKind): string {
  return PLACEHOLDERS[kind] ?? PLACEHOLDERS.reflection;
}

export const KIND_LABEL: Record<EntryKind, string> = {
  reflection: 'Reflection',
  prayer: 'Prayer',
  note: 'Note',
};
