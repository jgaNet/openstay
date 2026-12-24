import { useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useAccount } from '@web/stores/account';

const COPY = {
  fr: {
    title: "Vérification de l'e-mail",
    tag: 'E-mail vérifié',
    lede: 'Un e-mail vérifié est nécessaire pour réserver et pour publier. Nous vous envoyons un code à six chiffres.',
    send: 'Recevoir un code',
    code: 'Code reçu',
    verify: 'Vérifier',
  },
  en: {
    title: 'Email verification',
    tag: 'Email verified',
    lede: 'A verified email is needed to book and to publish. We send you a six-digit code.',
    send: 'Send me a code',
    code: 'Code received',
    verify: 'Verify',
  },
};

/** Verifying the account's email: a code of six digits sent by email, then typed here. */
export function EmailVerificationCard({ configured }: { configured: boolean }) {
  const T = words();
  const copy = COPY[lang()];
  const { me, auth, refresh } = useAccount();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [sending, runSend] = useBusy();
  const [verifying, runVerify] = useBusy();
  const code = useRef<HTMLInputElement>(null);

  const send = () => {
    if (!configured) return;
    hide();
    void runSend(async () => {
      const made = await command('/accounts/me/email/verify-request', { body: {}, auth });
      if (made) {
        show('ok', T.codeSent);
        code.current?.focus();
      }
    });
  };
  const verify = (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    void runVerify(async () => {
      const made = await command('/accounts/me/email/verify', { body: { code: code.current?.value.trim() }, auth });
      if (made) {
        show('ok', T.verified);
        await refresh();
      }
    });
  };

  const verified = Boolean(me?.emailVerified);
  return (
    <FoldCard
      fold="verification"
      titleId="ver-title"
      title={copy.title}
      tag={
        <span class="tag" id="ver-tag" hidden={!verified}>
          {copy.tag}
        </span>
      }
    >
      <div id="ver-todo" hidden={verified}>
        <p class="lede">{copy.lede}</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <Button class="pill-btn" id="ver-send" type="button" busy={sending} disabled={!configured} onClick={send}>
            {copy.send}
          </Button>
        </div>
        <form id="form-verify" class="inline" style="margin-top:14px" onSubmit={verify}>
          <div class="field">
            <label for="code">{copy.code}</label>
            <input
              id="code"
              name="code"
              type="text"
              inputMode="numeric"
              autocomplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              ref={code}
            />
          </div>
          <Button class="pill-btn primary" type="submit" busy={verifying} disabled={!configured}>
            {copy.verify}
          </Button>
        </form>
      </div>
    </FoldCard>
  );
}
