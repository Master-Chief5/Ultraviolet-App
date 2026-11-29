import { describe, expect, it } from 'vitest';
import { PLAN_DAYS, isReminderId, planNativeReminders, reminderId, type PlanInput } from './plan';
import { syncNativeReminders, type NotificationAdapter } from './native';

const at = (h: number, m = 0, d = 28) => new Date(2026, 10, d, h, m, 0);
const base = (over: Partial<PlanInput> = {}): PlanInput => ({
  now: at(6),
  reminder: { enabled: true, time: '07:30', eveningNudge: false },
  active: true,
  completedDays: [],
  todayRef: 'Psalm 27',
  streak: 4,
  atRisk: true,
  ...over,
});

describe('reminderId', () => {
  it('is stable per day and kind, and recognisable', () => {
    expect(reminderId('2026-11-28', 'daily')).toBe(202611281);
    expect(reminderId('2026-11-28', 'evening')).toBe(202611282);
    expect(isReminderId(202611281)).toBe(true);
    expect(isReminderId(1)).toBe(false);
    expect(reminderId('2099-12-31', 'evening')).toBeLessThan(2 ** 31);
  });
});

describe('planNativeReminders', () => {
  it('plans the next 14 days at the reminder time, today with the passage and streak', () => {
    const p = planNativeReminders(base());
    expect(p.schedule).toHaveLength(PLAN_DAYS);
    expect(p.schedule[0]).toMatchObject({
      id: 202611281,
      day: '2026-11-28',
      title: 'Today’s reading is ready',
    });
    expect(p.schedule[0].at).toEqual(at(7, 30));
    expect(p.schedule[0].body).toBe('Psalm 27 · keep your 4-day streak');
    expect(p.schedule[1].body).toBe('A few quiet minutes with Scripture.');
    expect(p.schedule[13].day).toBe('2026-12-11');
    expect(p.cancel).toEqual([]);
  });

  it('skips today once the time has passed', () => {
    const p = planNativeReminders(base({ now: at(9) }));
    expect(p.schedule[0].day).toBe('2026-11-29');
    expect(p.schedule).toHaveLength(PLAN_DAYS - 1);
  });

  it('skips and cancels today once the reading is complete', () => {
    const p = planNativeReminders(base({ completedDays: ['2026-11-28'], pending: [202611281] }));
    expect(p.schedule.every((s) => s.day !== '2026-11-28')).toBe(true);
    expect(p.cancel).toContain(202611281);
    expect(p.cancel).toContain(202611282);
  });

  it('adds the evening nudge when on and when the reminder is early enough', () => {
    const p = planNativeReminders(
      base({ reminder: { enabled: true, time: '07:30', eveningNudge: true } }),
    );
    expect(p.schedule).toHaveLength(PLAN_DAYS * 2);
    const ev = p.schedule.find((s) => s.id === 202611282)!;
    expect(ev.at).toEqual(at(20, 30));
    expect(ev.title).toBe('Before the day ends');
    const late = planNativeReminders(
      base({ reminder: { enabled: true, time: '19:00', eveningNudge: true } }),
    );
    expect(late.schedule).toHaveLength(PLAN_DAYS);
  });

  it('plans nothing and cancels everything pending when off or inactive', () => {
    const pending = [202611281, 202611291, 1];
    for (const over of [
      { reminder: { enabled: false, time: '07:30', eveningNudge: false } },
      { active: false },
    ]) {
      const p = planNativeReminders(base({ ...over, pending }));
      expect(p.schedule).toEqual([]);
      expect(p.cancel).toEqual(expect.arrayContaining([202611281, 202611291]));
      expect(p.cancel).not.toContain(1);
    }
  });

  it('cancels pending reminders that are no longer planned (time changed days)', () => {
    const p = planNativeReminders(base({ now: at(9), pending: [202611281, 202611291] }));
    expect(p.cancel).toEqual([202611281]);
  });
});

function fake(pending: number[] = []) {
  const calls: string[] = [];
  const state = { pending: new Set(pending), delivered: new Set<number>() };
  const adapter: NotificationAdapter = {
    permission: async () => 'granted',
    requestPermission: async () => 'granted',
    ensureChannel: async () => void calls.push('channel'),
    pendingIds: async () => [...state.pending],
    schedule: async (items) => {
      calls.push(`schedule:${items.length}`);
      for (const i of items) state.pending.add(i.id);
    },
    cancel: async (ids) => {
      calls.push(`cancel:${ids.join(',')}`);
      for (const id of ids) state.pending.delete(id);
    },
    removeDelivered: async (ids) => void calls.push(`removeDelivered:${ids.length}`),
  };
  return { adapter, calls, state };
}

describe('syncNativeReminders', () => {
  const input = {
    now: at(6),
    reminder: { enabled: true, time: '07:30', eveningNudge: false },
    onboarded: true,
    permission: 'granted' as const,
    completedDays: [] as string[],
  };

  it('creates the channel and schedules the plan', async () => {
    const f = fake();
    const r = await syncNativeReminders(f.adapter, input);
    expect(f.calls).toEqual(['channel', `schedule:${PLAN_DAYS}`]);
    expect(r.next).toEqual(at(7, 30));
    expect(f.state.pending.size).toBe(PLAN_DAYS);
  });

  it('cancels today the moment the reading is completed', async () => {
    const f = fake();
    await syncNativeReminders(f.adapter, input);
    await syncNativeReminders(f.adapter, { ...input, completedDays: ['2026-11-28'] });
    expect(f.state.pending.has(202611281)).toBe(false);
    expect(f.state.pending.has(202611291)).toBe(true);
    expect(f.calls).toContain('removeDelivered:2');
  });

  it('clears everything when permission is missing, and leaves foreign ids alone', async () => {
    const f = fake([202611281, 202611301, 1]);
    const r = await syncNativeReminders(f.adapter, { ...input, permission: 'denied' });
    expect(r.scheduled).toEqual([]);
    expect([...f.state.pending]).toEqual([1]);
  });
});
