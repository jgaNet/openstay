import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { secondProof, useAccount } from '@web/stores/account';

declare global {
  interface Window {
    QRCode?: any;
  }
}

const COPY = {
  fr: { title: 'Double authentification', tag: 'Activée' },
  en: { title: 'Two-factor authentication', tag: 'On' },
};

/** The QR code of the secret, drawn by qrcodejs, loaded only when it is needed; the secret in text says the same. */
function Qr({ text, label }: { text: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const draw = () => {
      try {
        new window.QRCode(el, { text, width: 180, height: 180, correctLevel: window.QRCode.CorrectLevel.M });
      } catch {
        setFailed(true);
      }
    };
    if (window.QRCode) return draw();
    const js = document.createElement('script');
    js.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    js.onload = draw;
    js.onerror = () => setFailed(true);
    document.head.appendChild(js);
  }, [text]);
  return <div class="tfa-qr" id="tfa-qr" aria-label={label} ref={box} hidden={failed} />;
}

type Mode = { kind: 'as-set' } | { kind: 'setting'; secret: string } | { kind: 'codes'; codes: string[] };

/** The way it is turned off: the password and a code prove it is the person (ADR 155); every other session is signed out. */
function TurnOff({ onDone }: { onDone: () => void }) {
  const F = words().tfa;
  const { auth, refresh, renewed } = useAccount();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const submit = (e: Event) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const f = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
    void run(async () => {
      hide();
      const body = { password: f('password'), ...secondProof(f('code')) };
      const done = await command('/accounts/me/2fa/disable', { body, auth });
      if (!done) return;
      renewed(done);
      show('ok', F.turnedOff);
      await refresh();
      onDone();
    });
  };
  return (
    <>
      <p class="lede">{F.on}</p>
      <form id="tfa-off" class="inline" noValidate onSubmit={submit}>
        <div class="field">
          <label for="tfa-off-password">{F.password}</label>
          <input id="tfa-off-password" name="password" type="password" autocomplete="current-password" required />
        </div>
        <div class="field">
          <label for="tfa-off-code">{F.codeOrRecovery}</label>
          <input id="tfa-off-code" name="code" type="text" autocomplete="one-time-code" required />
        </div>
        <Button class="pill-btn" type="submit" busy={busy}>
          {F.turnOff}
        </Button>
      </form>
    </>
  );
}

/**
 * Two-factor sign-in (request 77): a secret for an authenticator app, shown as a QR code and in text, confirmed with a code of six
 * digits, which answers ten recovery codes to keep; turned off with a code or a recovery code. An administrator needs it to act as
 * an account (ADR 125).
 */
export function TwoFactorCard({ ready }: { ready: boolean }) {
  const F = words().tfa;
  const copy = COPY[lang()];
  const { me, auth, refresh, renewed } = useAccount();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [starting, runStart] = useBusy();
  const [confirming, runConfirm] = useBusy();
  const [mode, setMode] = useState<Mode>({ kind: 'as-set' });
  const [tagShown, setTagShown] = useState<boolean | null>(null);
  const asSet = () => {
    setTagShown(null);
    setMode({ kind: 'as-set' });
  };

  const start = () =>
    runStart(async () => {
      hide();
      const started = await command('/accounts/me/2fa', { body: undefined, auth });
      if (!started) return;
      setMode({ kind: 'setting', secret: String((started.result as { secret: string }).secret) });
    });
  const confirm = (e: Event) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    void runConfirm(async () => {
      hide();
      const code = (form.elements.namedItem('code') as HTMLInputElement).value.trim();
      const confirmed = await command('/accounts/me/2fa/confirm', { body: { code }, auth });
      if (!confirmed) return;
      const codes = (confirmed.result as { recoveryCodes?: string[] } | undefined)?.recoveryCodes || [];
      renewed(confirmed);
      await refresh();
      setMode({ kind: 'codes', codes });
      setTagShown(true);
    });
  };
  const copyCodes = async (codes: string[]) => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      show('ok', F.copied);
    } catch {
      show('notice', F.copyByHand);
    }
  };

  let body = null;
  if (ready && me && mode.kind === 'as-set') body = me.twoFactor ? <TurnOff onDone={asSet} /> : null;
  if (ready && me && mode.kind === 'as-set' && !me.twoFactor)
    body = (
      <>
        <p class="lede">{F.off}</p>
        <Button class="pill-btn primary" id="tfa-start" type="button" busy={starting} onClick={start}>
          {F.turnOn}
        </Button>
      </>
    );
  if (mode.kind === 'setting' && me) {
    const uri =
      'otpauth://totp/' +
      encodeURIComponent('Akoste:' + me.email) +
      '?secret=' +
      mode.secret +
      '&issuer=Akoste&algorithm=SHA1&digits=6&period=30';
    body = (
      <ol class="tfa-steps">
        <li>
          {F.step1}
          <Qr text={uri} label={F.qr} />
          <p class="muted small">
            {F.manual} <code class="tfa-secret">{mode.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
          </p>
        </li>
        <li>
          {F.step2}
          <form id="tfa-confirm" class="inline" noValidate onSubmit={confirm}>
            <div class="field">
              <label for="tfa-code">{F.code}</label>
              <input
                id="tfa-code"
                name="code"
                type="text"
                inputMode="numeric"
                autocomplete="one-time-code"
                maxLength={6}
                required
              />
            </div>
            <Button class="pill-btn primary" type="submit" busy={confirming}>
              {F.confirm}
            </Button>
          </form>
        </li>
      </ol>
    );
  }
  if (mode.kind === 'codes') {
    const codes = mode.codes;
    body = (
      <>
        <p class="alert ok">{F.turnedOn}</p>
        <p>
          <b>{F.recovery}</b>
        </p>
        <ul class="tfa-codes">
          {codes.map(c => (
            <li key={c}>
              <code>{c}</code>
            </li>
          ))}
        </ul>
        <div class="actions">
          <button class="pill-btn" id="tfa-copy" type="button" onClick={() => void copyCodes(codes)}>
            {F.copy}
          </button>
          <button class="pill-btn primary" id="tfa-done" type="button" onClick={asSet}>
            {F.kept}
          </button>
        </div>
      </>
    );
  }

  const tag = tagShown ?? Boolean(ready && me?.twoFactor);
  return (
    <FoldCard
      fold="security"
      titleId="tfa-title"
      title={copy.title}
      tag={
        <span class="tag" id="tfa-tag" hidden={!tag}>
          {copy.tag}
        </span>
      }
    >
      <div id="tfa">{body}</div>
    </FoldCard>
  );
}
