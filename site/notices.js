// The account's notifications (request 75, ADR 129): the three kinds an account turns on and off (GET and PUT
// /accounts/me/notices), which the email and the push both follow, and the push on this device: the browser subscribes with the
// key Port Ouvert answers (GET /push-subscriptions/key), the subscription is handed to Port Ouvert (POST
// /accounts/me/push-subscriptions) and its id kept on the device to turn it off (DELETE /accounts/me/push-subscriptions/{id}).
// The two kinds that are always on are shown as such. On iPhone and iPad, a page receives pushes only once on the home screen.
(() => {
  const S = window.OpenStay;
  const N = window.OPENSTAY_NOTICES_UI;
  const box = document.getElementById('notices');
  const alertBox = document.getElementById('notices-alert');
  if (!S || !N || !box || !alertBox || !S.api) return;
  const auth = S.token.get();
  if (!auth) return;
  const { show, hide, command, busy } = S.page({
    T: { ...N, errors: N.errors },
    alertBox,
    loginHref: '../login/',
  });
  const esc = S.esc;
  const KEPT = 'openstay.push';
  const kept = {
    get() {
      try {
        return JSON.parse(localStorage.getItem(KEPT) || 'null');
      } catch {
        return null;
      }
    },
    set(value) {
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

  render();

  async function render() {
    const r = await S.call('/accounts/me/notices', { auth });
    if (r.status !== 200) return void (box.innerHTML = `<p class="alert error">${esc(N.network)}</p>`);
    const values = r.data;
    const kinds = Object.keys(N.kinds);
    box.innerHTML = `
      <form id="form-notices">
        <fieldset class="notice-kinds">
          <legend class="sr-only">${esc(N.legend)}</legend>
          ${kinds
            .map(
              kind =>
                `<label class="check"><input type="checkbox" name="${esc(kind)}" ${values[kind] ? 'checked' : ''} ${N.alwaysOn.includes(kind) ? 'disabled' : ''} /> <span>${esc(N.kinds[kind])}${N.alwaysOn.includes(kind) ? ` <span class="muted small">${esc(N.always)}</span>` : ''}</span></label>`,
            )
            .join('')}
        </fieldset>
        <div class="actions"><button class="pill-btn" type="submit">${esc(N.save)}</button></div>
      </form>
      <div class="push-card" id="push">
        <h3>${esc(N.deviceTitle)}</h3>
        <p class="muted" id="push-state">${esc(N.checking)}</p>
        <div class="actions" id="push-actions"></div>
      </div>`;
    document.getElementById('form-notices').addEventListener('submit', e => {
      e.preventDefault();
      const changes = {};
      for (const input of e.target.querySelectorAll('input[type="checkbox"]:not(:disabled)'))
        changes[input.name] = input.checked;
      busy(e.target.querySelector('button'), async () => {
        hide();
        const done = await command('/accounts/me/notices', { method: 'PUT', body: changes, auth });
        if (done) show('ok', N.saved);
      });
    });
    device();
  }

  // ---- this device --------------------------------------------------------------------------------------------------
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  function state(text, buttons = []) {
    document.getElementById('push-state').textContent = text;
    const actions = document.getElementById('push-actions');
    actions.replaceChildren(
      ...buttons.map(([label, primary, run]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pill-btn' + (primary ? ' primary' : '');
        b.textContent = label;
        b.addEventListener('click', () => busy(b, run));
        return b;
      }),
    );
  }

  async function registration() {
    await S.worker();
    return Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error('no service worker')), 8000)),
    ]);
  }

  async function device() {
    if (!supported()) return state(ios && !standalone() ? N.iosHomeScreen : N.unsupported);
    const key = await S.call('/push-subscriptions/key').catch(() => ({ status: 0 }));
    if (key.status !== 200) return state(N.network);
    if (!key.data.publicKey) return state(N.notOffered);
    if (Notification.permission === 'denied') return state(N.denied);

    let current = null;
    try {
      current = await (await registration()).pushManager.getSubscription();
    } catch {
      return state(N.unsupported);
    }
    const mine = kept.get();
    if (current && mine && mine.endpoint === current.endpoint)
      return state(N.on, [[N.turnOff, false, () => turnOff(current, mine)]]);
    state(N.off + (ios ? ' ' + N.iosNote : ''), [[N.turnOn, true, () => turnOn(key.data.publicKey)]]);
  }

  async function turnOn(publicKey) {
    hide();
    const permission = await Notification.requestPermission();
    if (permission !== 'granted')
      return void state(
        permission === 'denied' ? N.denied : N.off,
        permission === 'denied' ? [] : [[N.turnOn, true, () => turnOn(publicKey)]],
      );
    const reg = await registration();
    let subscription = await reg.pushManager.getSubscription();
    if (subscription && !sameKey(subscription, publicKey)) {
      await subscription.unsubscribe().catch(() => null);
      subscription = null;
    }
    subscription ??= await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytesOf(publicKey),
    });
    const json = subscription.toJSON();
    const done = await command('/accounts/me/push-subscriptions', {
      body: { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
      auth,
    });
    if (!done) return;
    kept.set({ id: done.result.id, endpoint: json.endpoint });
    show('ok', N.turnedOn);
    await device();
  }

  async function turnOff(subscription, mine) {
    hide();
    const done = await command('/accounts/me/push-subscriptions/' + encodeURIComponent(mine.id), {
      method: 'DELETE',
      auth,
    });
    if (!done) return;
    await subscription.unsubscribe().catch(() => null);
    kept.clear();
    show('ok', N.turnedOff);
    await device();
  }

  function sameKey(subscription, publicKey) {
    const key = subscription.options && subscription.options.applicationServerKey;
    if (!key) return true;
    const a = new Uint8Array(key);
    const b = bytesOf(publicKey);
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }

  function bytesOf(base64url) {
    const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(padded);
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
})();
