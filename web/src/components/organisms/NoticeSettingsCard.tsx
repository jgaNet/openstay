import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { LocalAlert, useLocalAlert } from '@web/components/molecules/LocalAlert';
import { useCommand, type CommandOptions } from '@web/hooks/useCommand';
import { lang, S } from '@web/lib/akoste';
import type { AlertKind } from '@web/stores/alert';

/** The words of the notices' part of the account page (`window.AKOSTE_NOTICES_UI`). */
type NoticeWords = Record<string, any> & { kinds: Record<string, string>; alwaysOn: string[] };

declare global {
  interface Window {
    AKOSTE_NOTICES_UI?: NoticeWords;
  }
}

const COPY = {
  fr: {
    title: 'Notifications',
    lede: "Ce qu'Akoste vous envoie par e-mail, et en notification sur les appareils où vous l'activez. Les mêmes réglages valent pour les deux.",
  },
  en: {
    title: 'Notifications',
    lede: 'What Akoste sends you by email, and as a notification on the devices where you turn it on. The same settings hold for both.',
  },
};

const KEPT = 'akoste.push';
type Kept = { id: string; endpoint: string };
const kept = {
  get(): Kept | null {
    try {
      return JSON.parse(localStorage.getItem(KEPT) || 'null');
    } catch {
      return null;
    }
  },
  set(value: Kept) {
    try {
      localStorage.setItem(KEPT, JSON.stringify(value));
    } catch {
      /* a private window keeps nothing: the device is turned off from the browser's settings */
    }
  },
  clear() {
    try {
      localStorage.removeItem(KEPT);
    } catch {
      /* nothing kept */
    }
  },
};

const ios =
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function bytesOf(base64url: string): Uint8Array {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

function sameKey(subscription: PushSubscription, publicKey: string): boolean {
  const key = subscription.options && subscription.options.applicationServerKey;
  if (!key) return true;
  const a = new Uint8Array(key);
  const b = bytesOf(publicKey);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await (S().worker as () => Promise<unknown>)();
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no service worker')), 8000)),
  ]);
}

type Action = { label: string; primary: boolean; run: () => Promise<void> };

/** A button of this device's notifications: at work while its step runs, a failure said in the part's alert box. */
function DeviceButton({ action, say }: { action: Action; say: (kind: AlertKind, message: ComponentChildren) => void }) {
  const N = window.AKOSTE_NOTICES_UI as NoticeWords;
  const [busy, setBusy] = useState(false);
  const click = async () => {
    setBusy(true);
    try {
      await action.run();
    } catch {
      say('error', N.network);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button class={'pill-btn' + (action.primary ? ' primary' : '')} type="button" busy={busy} onClick={click}>
      {action.label}
    </Button>
  );
}

/**
 * The account's notifications (the site's former notices.js, request 75, ADR 129): the kinds an account turns on and off (GET and PUT
 * /accounts/me/notices), which the email and the push both follow, and the push on this device: the browser subscribes with the key
 * Akoste answers (GET /push-subscriptions/key), the subscription is handed to Akoste (POST /accounts/me/push-subscriptions) and its
 * id kept on the device to turn it off (DELETE /accounts/me/push-subscriptions/{id}). The kinds that are always on are shown as
 * such. On iPhone and iPad, a page receives pushes only once on the home screen.
 */
export function NoticeSettingsCard({ auth }: { auth: string | null }) {
  const N = window.AKOSTE_NOTICES_UI;
  const copy = COPY[lang()];
  const alert = useLocalAlert();
  const { show, hide } = alert;
  const sendCommand = useCommand();
  const [values, setValues] = useState<Record<string, boolean> | 'failed' | null>(null);
  const [saving, setSaving] = useState(false);
  const [device, setDevice] = useState<{ text: string; actions: Action[] } | null>(null);
  const on = Boolean(N && S().api && auth);

  /** A command, its refusal said in this part's alert box. */
  const command = useCallback(
    async (path: string, options: CommandOptions) => {
      const outcome = await sendCommand(path, { ...options, quiet: true });
      if (!outcome) return null;
      if (outcome.status === 'SUCCESS') return outcome;
      show(outcome.status === 'PENDING' ? 'notice' : 'error', outcome.message);
      return null;
    },
    [sendCommand, show],
  );

  const state = (text: string, actions: Action[] = []) => setDevice({ text, actions });

  const readDevice = useCallback(async (): Promise<void> => {
    if (!N) return;
    if (!supported()) return state(ios && !standalone() ? N.iosHomeScreen : N.unsupported);
    const key = await S()
      .call<{ publicKey?: string }>('/push-subscriptions/key')
      .catch(() => ({ status: 0, data: null }));
    if (key.status !== 200 || !key.data) return state(N.network);
    const publicKey = key.data.publicKey;
    if (!publicKey) return state(N.notOffered);
    if (Notification.permission === 'denied') return state(N.denied);
    let current: PushSubscription | null = null;
    try {
      current = await (await registration()).pushManager.getSubscription();
    } catch {
      return state(N.unsupported);
    }
    const mine = kept.get();
    if (current && mine && mine.endpoint === current.endpoint) {
      const subscription = current;
      return state(N.on, [{ label: N.turnOff, primary: false, run: () => turnOff(subscription, mine) }]);
    }
    state(N.off + (ios ? ' ' + N.iosNote : ''), [{ label: N.turnOn, primary: true, run: () => turnOn(publicKey) }]);
  }, [N]);

  const turnOn = async (publicKey: string): Promise<void> => {
    if (!N) return;
    hide();
    const permission = await Notification.requestPermission();
    if (permission !== 'granted')
      return void state(
        permission === 'denied' ? N.denied : N.off,
        permission === 'denied' ? [] : [{ label: N.turnOn, primary: true, run: () => turnOn(publicKey) }],
      );
    const reg = await registration();
    let subscription = await reg.pushManager.getSubscription();
    if (subscription && !sameKey(subscription, publicKey)) {
      await subscription.unsubscribe().catch(() => null);
      subscription = null;
    }
    subscription ??= await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytesOf(publicKey) as BufferSource,
    });
    const json = subscription.toJSON();
    const done = await command('/accounts/me/push-subscriptions', {
      body: { endpoint: json.endpoint, keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth } },
      auth,
    });
    if (!done) return;
    kept.set({ id: (done.result as { id: string }).id, endpoint: String(json.endpoint) });
    show('ok', N.turnedOn);
    await readDevice();
  };

  const turnOff = async (subscription: PushSubscription, mine: Kept): Promise<void> => {
    if (!N) return;
    hide();
    const done = await command('/accounts/me/push-subscriptions/' + encodeURIComponent(mine.id), {
      method: 'DELETE',
      auth,
    });
    if (!done) return;
    await subscription.unsubscribe().catch(() => null);
    kept.clear();
    show('ok', N.turnedOff);
    await readDevice();
  };

  useEffect(() => {
    if (!on) return;
    void (async () => {
      const r = await S().call<Record<string, boolean>>('/accounts/me/notices', { auth });
      if (r.status !== 200 || !r.data) return setValues('failed');
      setValues(r.data);
      await readDevice();
    })();
  }, [on, auth, readDevice]);

  const save = async (e: Event) => {
    e.preventDefault();
    if (!N) return;
    const changes: Record<string, boolean> = {};
    for (const input of (e.currentTarget as HTMLFormElement).querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"]:not(:disabled)',
    ))
      changes[input.name] = input.checked;
    setSaving(true);
    try {
      hide();
      const done = await command('/accounts/me/notices', { method: 'PUT', body: changes, auth });
      if (done) show('ok', N.saved);
    } catch {
      show('error', N.network);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FoldCard fold="notifications" titleId="notices-title" title={copy.title}>
      <p class="lede">{copy.lede}</p>
      <LocalAlert id="notices-alert" state={alert.state} />
      <div id="notices">
        {N && values === 'failed' && <p class="alert error">{N.network}</p>}
        {N && values && values !== 'failed' && (
          <>
            <form id="form-notices" onSubmit={save}>
              <fieldset class="notice-kinds">
                <legend class="sr-only">{N.legend}</legend>
                {Object.keys(N.kinds).map(kind => {
                  const always = N.alwaysOn.includes(kind);
                  return (
                    <label class="check" key={kind}>
                      <input type="checkbox" name={kind} defaultChecked={Boolean(values[kind])} disabled={always} />{' '}
                      <span>
                        {N.kinds[kind]}
                        {always && (
                          <>
                            {' '}
                            <span class="muted small">{N.always}</span>
                          </>
                        )}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              <div class="actions">
                <Button class="pill-btn" type="submit" busy={saving}>
                  {N.save}
                </Button>
              </div>
            </form>
            <div class="push-card" id="push">
              <h3>{N.deviceTitle}</h3>
              <p class="muted" id="push-state">
                {device ? device.text : N.checking}
              </p>
              <div class="actions" id="push-actions">
                {device?.actions.map(action => (
                  <DeviceButton key={action.label} action={action} say={show} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </FoldCard>
  );
}
