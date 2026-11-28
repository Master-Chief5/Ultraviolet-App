/** Reminders: the switch walks through permission honestly; the status says what will really happen. */
import { useEffect, useState } from 'react';
import { Bell, BellOff, Clock, Download, MoonStar, Send, Share, SquarePlus } from 'lucide-react';
import { useSettings } from '@/store';
import { formatClock, nextOccurrence } from '@/lib/dates';
import { Button, RowItem, Sheet, Switch, toast } from '@/ui';
import {
  EVENING_TIME,
  eveningNudgeApplies,
  notificationSupport,
  requestNotificationPermission,
  sendTestNotification,
  useReminderStatus,
  type ReminderStatus,
} from '@/notifications';
import { usePwa } from '@/pwa';
import { isNative } from '@/native/platform';
import { ICON, Section } from './parts';

type SheetMode = 'ask' | 'denied' | 'ios' | null;

function formatNext(time: string): string {
  const next = nextOccurrence(time);
  const now = new Date();
  const sameDay = next.toDateString() === now.toDateString();
  return `${sameDay ? 'Today' : 'Tomorrow'} at ${formatClock(time)}`;
}

/** The honest status, as a headline, a supporting line and the three layers. */
export function describeStatus(
  s: Pick<ReminderStatus, 'permission' | 'push' | 'periodic' | 'serverReady'>,
  opts: { standalone: boolean; native?: boolean },
): { headline: string; detail: string } {
  if (opts.native) {
    if (s.permission === 'granted') {
      return {
        headline: 'Reminders arrive even when Selah is closed.',
        detail:
          'Your phone shows them at the time you chose, and Selah stays quiet on days you have already read.',
      };
    }
    return {
      headline:
        s.permission === 'denied'
          ? 'Notifications are turned off for Selah.'
          : 'Notifications are not allowed yet.',
      detail:
        'Allow notifications for Selah and the reminder will arrive each day, even when Selah is closed.',
    };
  }
  if (s.permission === 'denied') {
    return {
      headline: 'Notifications are blocked for Selah.',
      detail:
        'You will see the reminder inside Selah when it is open. Allow notifications to get it on your lock screen.',
    };
  }
  if (s.permission !== 'granted') {
    return {
      headline: 'Reminders appear inside Selah only.',
      detail: 'Allow notifications so the reminder can reach you when Selah is in the background.',
    };
  }
  if (s.push === 'active') {
    return {
      headline: 'Reminders arrive even when Selah is closed.',
      detail: 'Delivered by the reminder service, and skipped once you have read.',
    };
  }
  if (s.periodic === 'active') {
    return {
      headline: 'Reminders usually arrive even when Selah is closed.',
      detail:
        'Your device lets Selah check in the background a few times a day, so the timing can drift a little.',
    };
  }
  return {
    headline: 'On this device reminders arrive while Selah is open or recently used.',
    detail: opts.standalone
      ? 'To get them when Selah is fully closed, deploy the reminder service.'
      : 'Install the app, or deploy the reminder service, to get them when Selah is closed.',
  };
}

const LAYER_TEXT: Record<string, string> = {
  active: 'On',
  off: 'Off',
  pending: 'Waiting for permission',
  denied: 'Blocked',
  unavailable: 'Not available here',
  error: 'Could not connect',
};

export function RemindersSection() {
  const reminder = useSettings((s) => s.reminder);
  const updateReminder = useSettings((s) => s.updateReminder);
  const status = useReminderStatus();
  const canInstall = usePwa((s) => s.canInstall);
  const standalone = usePwa((s) => s.standalone);
  const ios = usePwa((s) => s.ios);
  const promptInstall = usePwa((s) => s.promptInstall);
  const [sheet, setSheet] = useState<SheetMode>(null);
  const [busy, setBusy] = useState(false);
  const [time, setTime] = useState(reminder.time);

  useEffect(() => setTime(reminder.time), [reminder.time]);

  const enable = () => {
    updateReminder({ enabled: true });
    toast.success(`Reminders on · ${formatClock(reminder.time)} each day`);
  };

  const onToggle = (on: boolean) => {
    if (!on) {
      updateReminder({ enabled: false });
      return;
    }
    const support = notificationSupport();
    if (!support.supported) {
      if (support.needsInstall) setSheet('ios');
      else enable(); // in-app reminders still work
      return;
    }
    if (support.permission === 'granted') enable();
    else setSheet(support.permission === 'denied' ? 'denied' : 'ask');
  };

  const allow = async () => {
    setBusy(true);
    const result = await requestNotificationPermission();
    setBusy(false);
    if (result === 'granted') {
      setSheet(null);
      enable();
    } else if (result === 'denied') {
      setSheet('denied');
    } else {
      setSheet(null);
    }
  };

  const test = async () => {
    setBusy(true);
    const r = await sendTestNotification();
    setBusy(false);
    if (r.ok)
      toast.success(
        r.via === 'push'
          ? 'Sent through the reminder service. It should arrive in a moment.'
          : 'Sent. It should appear in a moment.',
      );
    else toast.error(r.reason ?? 'The notification could not be shown.');
  };

  const commitTime = (value: string) => {
    if (/^\d{2}:\d{2}$/.test(value) && value !== reminder.time) updateReminder({ time: value });
  };

  const nudgeApplies = eveningNudgeApplies(reminder.time);
  const native = isNative();
  const { headline, detail } = describeStatus(status, { standalone, native });
  const permissionBlocked = status.permission === 'denied';

  return (
    <Section id="reminders" title="Reminders">
      <RowItem
        icon={reminder.enabled ? <Bell {...ICON} /> : <BellOff {...ICON} />}
        title="Daily reminder"
        description={
          reminder.enabled
            ? formatNext(reminder.time)
            : 'A gentle nudge to come back to the day’s reading'
        }
        trailing={<Switch checked={reminder.enabled} onChange={onToggle} label="Daily reminder" />}
      />
      <RowItem
        icon={<Clock {...ICON} />}
        title={<label htmlFor="settings-reminder-time">Time</label>}
        description="Your local time"
        trailing={
          <input
            id="settings-reminder-time"
            type="time"
            className="field settings-time"
            value={time}
            required
            onChange={(e) => {
              setTime(e.target.value);
              commitTime(e.target.value);
            }}
            onBlur={() => setTime(reminder.time)}
          />
        }
      />
      <RowItem
        icon={<MoonStar {...ICON} />}
        title="Evening nudge"
        description={
          nudgeApplies
            ? `At ${formatClock(EVENING_TIME)}, only if the reading is still waiting`
            : 'Only available when your reminder is before 6:30 pm'
        }
        trailing={
          <Switch
            checked={reminder.eveningNudge && nudgeApplies}
            disabled={!nudgeApplies}
            onChange={(v) => updateReminder({ eveningNudge: v })}
            label="Evening nudge"
          />
        }
      />
      <RowItem
        icon={<Send {...ICON} />}
        title="Send a test notification"
        description="See how it will look on this device"
        onClick={busy ? undefined : () => void test()}
      />

      {reminder.enabled && (
        <div className="settings-status" role="status" aria-live="polite">
          <p className="settings-status__headline">{headline}</p>
          <p className="settings-status__detail">{detail}</p>
          {!native && (
            <ul className="settings-layers">
              <Layer name="While Selah is open" state={status.local} />
              <Layer name="Background check" state={status.periodic} />
              <Layer
                name="Reminder service"
                state={
                  status.push === 'unavailable' && !status.serverReady ? 'notDeployed' : status.push
                }
              />
            </ul>
          )}
          {native && status.native === 'error' && status.lastError && (
            <p className="settings-status__detail faint">{status.lastError}</p>
          )}
          {status.lastError && status.push === 'error' && (
            <p className="settings-status__detail faint">{status.lastError}</p>
          )}
          <div className="row row--wrap settings-status__actions">
            {permissionBlocked && (
              <Button size="sm" variant="outline" onClick={() => setSheet('denied')}>
                How to allow
              </Button>
            )}
            {!native && canInstall && !standalone && (
              <Button
                size="sm"
                variant="glass"
                icon={<Download {...ICON} />}
                onClick={() => void promptInstall()}
              >
                Install Selah
              </Button>
            )}
            {!native && ios && !standalone && (
              <Button
                size="sm"
                variant="glass"
                icon={<SquarePlus {...ICON} />}
                onClick={() => setSheet('ios')}
              >
                Add to Home Screen
              </Button>
            )}
          </div>
        </div>
      )}

      <Sheet
        open={sheet === 'ask'}
        onClose={() => setSheet(null)}
        title="A daily reminder"
        footer={
          <div className="row settings-sheet-actions">
            <Button variant="ghost" onClick={() => setSheet(null)}>
              Not now
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void allow()}>
              Allow notifications
            </Button>
          </div>
        }
      >
        <div className="stack settings-sheet">
          <p>
            Once a day at <strong className="gold-text">{formatClock(reminder.time)}</strong>, Selah
            can let you know your reading is waiting — and stays quiet on days you have already
            read.
          </p>
          <p className="muted">
            {native ? 'Android' : 'Your browser'} will ask for permission next. You can change the
            time or turn it off here at any time.
          </p>
        </div>
      </Sheet>

      <Sheet
        open={sheet === 'denied'}
        onClose={() => setSheet(null)}
        title="Notifications are blocked"
        footer={
          <div className="row settings-sheet-actions">
            <Button variant="ghost" onClick={() => setSheet(null)}>
              Close
            </Button>
            {!reminder.enabled && (
              <Button
                variant="glass"
                onClick={() => {
                  setSheet(null);
                  enable();
                }}
              >
                Remind me inside Selah
              </Button>
            )}
          </div>
        }
      >
        <div className="stack settings-sheet">
          <p>
            Selah cannot show notifications until you allow them again. Only you can change this, in
            your device settings:
          </p>
          {native ? (
            <ol className="settings-steps">
              <li>
                Long-press the Selah icon and choose <em>App info</em> (or open Settings → Apps →
                Selah).
              </li>
              <li>
                Open <em>Notifications</em> and turn them on.
              </li>
            </ol>
          ) : (
            <ol className="settings-steps">
              <li>
                <strong>In a browser:</strong> tap the icon to the left of the address, open{' '}
                <em>Site settings</em> (or <em>Permissions</em>) and set Notifications to{' '}
                <em>Allow</em>.
              </li>
              <li>
                <strong>Installed app on Android:</strong> long-press the Selah icon, choose{' '}
                <em>App info</em> → <em>Notifications</em>.
              </li>
              <li>
                <strong>iPhone or iPad:</strong> Settings → Notifications → Selah → Allow
                Notifications.
              </li>
            </ol>
          )}
          <p className="muted">Then come back here — Selah notices the change by itself.</p>
        </div>
      </Sheet>

      <Sheet
        open={sheet === 'ios'}
        onClose={() => setSheet(null)}
        title="Add Selah to your Home Screen"
      >
        <div className="stack settings-sheet">
          <p>On iPhone and iPad, notifications work once Selah lives on your Home Screen.</p>
          <ol className="settings-steps">
            <li>
              Tap{' '}
              <Share
                size={16}
                strokeWidth={1.8}
                aria-label="Share"
                className="settings-inline-icon"
              />{' '}
              <strong>Share</strong> in Safari’s toolbar.
            </li>
            <li>
              Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
            </li>
            <li>Open Selah from the new icon and turn the reminder on here.</li>
          </ol>
          <p className="muted">
            The Home Screen app keeps its own storage. If you have history here, export a backup
            first (Your data, below) and import it there.
          </p>
        </div>
      </Sheet>
    </Section>
  );
}

function Layer({ name, state }: { name: string; state: string }) {
  const text = state === 'notDeployed' ? 'Not deployed' : (LAYER_TEXT[state] ?? state);
  return (
    <li className={`settings-layer settings-layer--${state === 'active' ? 'on' : 'off'}`}>
      <span className="settings-layer__dot" aria-hidden />
      <span className="settings-layer__name">{name}</span>
      <span className="settings-layer__state">{text}</span>
    </li>
  );
}
