import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { fillIn, unfold, useAccount } from '@web/stores/account';

type Version = { version: string; effectiveAt?: string; publishedAt?: string; text: string; upcoming?: Version | null };

declare global {
  interface Window {
    renderTerms?: (container: HTMLElement, text: string, options: { prefix: string; contents: string }) => void;
  }
}

const COPY = {
  fr: {
    title: "Conditions d'Akoste",
    lede: "Vous lisez la version en vigueur et vous l'acceptez une fois ; une nouvelle version vous est annoncée au moins quinze jours avant de s'appliquer.",
  },
  en: {
    title: "Akoste's terms",
    lede: 'You read the version in force and accept it once; a new version is announced to you at least fifteen days before it takes effect.',
  },
};

/**
 * Akoste's terms (GET /terms): the version in force, its text read as it is written (terms-text.js, `window.renderTerms`), accepted
 * once; the next version, announced before it takes effect (terms, article 4.2), may be accepted in advance. Accepting them is the
 * declaration of being eighteen or older (terms, article 3.1): the button says both.
 */
export function AccountTermsCard() {
  const T = words();
  const L = T.labels;
  const copy = COPY[lang()];
  const { me, auth, refresh } = useAccount();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [accepting, runAccept] = useBusy();
  const [acceptingNext, runAcceptNext] = useBusy();
  const [terms, setTerms] = useState<{ read: false } | { read: true; current: Version | null }>({ read: false });
  const text = useRef<HTMLDivElement>(null);

  const read = useCallback(async () => {
    const r = await S().call<Version>('/terms');
    setTerms({ read: true, current: r.status === 200 ? r.data : null });
  }, []);
  const ready = Boolean(me);
  useEffect(() => {
    if (ready) void read();
  }, [ready, read]);

  const current = terms.read ? terms.current : null;
  const next = current?.upcoming ?? null;
  const nextDone = !!next && !!me && me.termsAccepted === next.version;
  const done = !!current && !!me && (me.termsAccepted === current.version || nextDone);
  useEffect(() => {
    if (!current || !text.current) return;
    window.renderTerms?.(text.current, current.text, { prefix: 'account-article', contents: L.termsContents });
    // Terms still to accept are what is left to do: their card opens by itself.
    if (!done) unfold('terms');
  }, [current, done, L]);

  const day = (iso: string) => new Date(iso).toLocaleDateString(T.locale, { dateStyle: 'long' });
  const accept = (version: string) =>
    (current && version === current.version ? runAccept : runAcceptNext)(async () => {
      hide();
      const made = await command('/accounts/me/terms/accept', { body: { version }, auth });
      if (!made) return;
      show('ok', T.termsAccepted);
      await refresh();
      await read();
    });

  return (
    <FoldCard
      fold="terms"
      titleId="terms-title"
      title={copy.title}
      tag={
        <span class="tag" id="terms-tag" hidden={!done}>
          {current ? fillIn(L.termsDone, { version: nextDone && next ? next.version : current.version }) : null}
        </span>
      }
    >
      <p class="lede">{copy.lede}</p>
      <p class="muted" id="terms-meta">
        {terms.read
          ? current
            ? fillIn(L.termsPub, { date: day(current.effectiveAt || current.publishedAt || '') }) +
              ' · ' +
              current.version
            : L.termsNone
          : null}
      </p>
      <div class="terms-text" id="terms-text" hidden={!current} ref={text} />
      <Button
        class="pill-btn primary"
        id="terms-accept"
        type="button"
        hidden={!current || done}
        busy={accepting}
        onClick={current ? () => accept(current.version) : undefined}
      >
        {current ? fillIn(L.termsAccept, { version: current.version }) : null}
      </Button>
      <p class="muted" id="terms-next" hidden={!next}>
        {next
          ? fillIn(nextDone ? L.termsNextDone : L.termsNext, {
              version: next.version,
              date: day(next.effectiveAt || ''),
            })
          : null}
      </p>
      <Button
        class="pill-btn"
        id="terms-accept-next"
        type="button"
        hidden={!next || nextDone}
        busy={acceptingNext}
        onClick={next ? () => accept(next.version) : undefined}
      >
        {next ? fillIn(L.termsAccept, { version: next.version }) : null}
      </Button>
    </FoldCard>
  );
}
