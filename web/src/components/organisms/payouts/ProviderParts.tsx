import { useEffect, useState } from 'preact/hooks';

import { S, words } from '@web/lib/akoste';

import { failure } from './PayoutParts';

type View = { status: string };
type Session =
  | { kind: 'link'; url?: string }
  | { kind: 'embedded'; clientSecret: string; publishableKey: string; components: string[] };
type ConnectElement = HTMLElement & { setOnExit?(listener: () => void): void };
type Connect = { create(name: string): ConnectElement; update?(options: unknown): void };
type StripeConnect = {
  init?(options: unknown): Connect;
  onLoad?(ready: () => void): void;
};

declare global {
  interface Window {
    StripeConnect?: StripeConnect;
  }
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; text: string }
  | { kind: 'link'; url: string | null }
  | { kind: 'parts'; parts: { name: string; element: ConnectElement }[] };

// A phone, as account.css draws it with less padding in the card; the compact sizes are Stripe's own appearance variables.
const PHONE = '(max-width: 480px)';
const COMPACT = {
  fontSizeBase: '14px',
  buttonLabelFontSize: '13px',
  buttonPaddingX: '10px',
  buttonPaddingY: '6px',
  spacingUnit: '6px',
  inputFieldPaddingX: '10px',
  inputFieldPaddingY: '8px',
};

/**
 * Stripe's components draw in the page's own colours (home.css), read in the scheme the page is shown in: their default text is
 * dark, and on the dark scheme it could hardly be read. They sit on the page itself, not in a card (account.css): their
 * background is the page's, and the blocks they draw take the cards' corners. The fallbacks are the light scheme's.
 */
function appearance() {
  const css = getComputedStyle(document.documentElement);
  const color = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const teal = color('--teal', '#1b4a61');
  return {
    variables: {
      fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      colorPrimary: teal,
      colorBackground: color('--bg', '#f3efe6'),
      colorText: color('--ink', '#0b2433'),
      colorSecondaryText: color('--muted', '#3d5562'),
      colorBorder: color('--line', '#e2dccf'),
      buttonPrimaryColorBackground: teal,
      buttonPrimaryColorBorder: teal,
      buttonPrimaryColorText: color('--on-teal', '#ffffff'),
      buttonSecondaryColorBackground: color('--surface', '#ffffff'),
      buttonSecondaryColorBorder: color('--line', '#e2dccf'),
      buttonSecondaryColorText: color('--ink', '#0b2433'),
      borderRadius: '14px',
      buttonBorderRadius: '999px',
      formBorderRadius: '10px',
      badgeBorderRadius: '999px',
      overlayBorderRadius: '18px',
      // On a phone, the same components a size smaller and closer together, so that each block and its button fit the card.
      ...(window.matchMedia?.(PHONE).matches ? COMPACT : {}),
    },
  };
}

// Stripe's Connect.js, from Stripe, once: it lends the page `window.StripeConnect`.
let connectJsLoading: Promise<StripeConnect> | null = null;
function connectJs(): Promise<StripeConnect> {
  if (window.StripeConnect && window.StripeConnect.init) return Promise.resolve(window.StripeConnect);
  connectJsLoading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://connect-js.stripe.com/v1.0/connect.js';
    script.async = true;
    script.onload = () => {
      const connect = window.StripeConnect;
      if (connect && connect.onLoad) connect.onLoad(() => resolve(connect));
      else if (connect && connect.init) resolve(connect);
      else reject(new Error('connect.js'));
    };
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return connectJsLoading;
}

/** A part of Stripe's components: its title, and the element Stripe draws, put in once. */
function Part({ name, element }: { name: string; element: ConnectElement }) {
  const T = words();
  const title = T.parts?.[name];
  const put = (box: HTMLElement | null) => {
    if (box && element.parentNode !== box) box.appendChild(element);
  };
  // Stripe's notices show only when it has one: no card around them, so that none leaves an empty one.
  return name === 'notification_banner' ? (
    <div class="provider-notices" ref={put}>
      {title && <h2>{title}</h2>}
    </div>
  ) : (
    <section class="auth-card provider-part" ref={put}>
      {title && <h2>{title}</h2>}
    </section>
  );
}

/**
 * The provider's form in this page (`#provider`): the onboarding while the account is pending, its management once it is
 * enabled, with Stripe Connect's embedded components loaded from the session the API asks of Stripe at each visit
 * (GET /hosts/me/payout-account/session), or the provider's onboarding link when it has no components. Leaving the onboarding,
 * the page reads the account again.
 */
export function ProviderParts({ view, auth, again }: { view: View; auth: string; again(): void }) {
  const T = words();
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    let gone = false;
    (async () => {
      const r = await S().call<Session>('/hosts/me/payout-account/session', { auth });
      if (gone) return;
      if (r.status !== 200 || !r.data) return setState({ kind: 'error', text: failure(r.data) });
      const first = r.data;
      if (first.kind === 'link') {
        if (view.status !== 'pending') return setState({ kind: 'parts', parts: [] });
        return setState({ kind: 'link', url: S().followable(first.url) });
      }
      let secret: string | null = first.clientSecret;
      // The first secret serves once; each later one (an expired session, a reload of a component) is a new session.
      const fetchClientSecret = async () => {
        if (secret) {
          const once = secret;
          secret = null;
          return once;
        }
        const again = await S().call<Session>('/hosts/me/payout-account/session', { auth });
        if (again.status !== 200 || !again.data || again.data.kind !== 'embedded') throw new Error(failure(again.data));
        return again.data.clientSecret;
      };
      try {
        const StripeConnect = await connectJs();
        if (gone || !StripeConnect.init) return;
        const connect = StripeConnect.init({
          publishableKey: first.publishableKey,
          fetchClientSecret,
          locale: T.stripeLocale,
          appearance: appearance(),
          // Akoste's own typefaces, from the site: Stripe draws in a frame of its own, which loads them from this sheet.
          fonts: [{ cssSrc: new URL('/fonts/fonts.css', location.origin).href }],
        });
        // The page follows the device's scheme and width, and so do Stripe's components, should either change while it is open.
        for (const query of ['(prefers-color-scheme: dark)', PHONE]) {
          window.matchMedia?.(query).addEventListener?.('change', () => {
            if (connect.update) connect.update({ appearance: appearance() });
          });
        }
        const wanted =
          view.status === 'pending' ? ['account_onboarding'] : ['notification_banner', 'account_management', 'payouts'];
        const shown = wanted.filter(name => first.components.includes(name));
        if (!shown.length && first.components.includes('account_onboarding')) shown.push('account_onboarding');
        setState({
          kind: 'parts',
          parts: shown.map(name => {
            const element = connect.create(name.replace(/_/g, '-'));
            if (name === 'account_onboarding') element.setOnExit?.(() => again());
            return { name, element };
          }),
        });
      } catch {
        if (!gone) setState({ kind: 'error', text: T.providerUnreachable });
      }
    })();
    return () => {
      gone = true;
    };
    // The session is asked once for the account the page read.
  }, [auth, view, again, T.stripeLocale, T.providerUnreachable]);

  return (
    <div id="provider">
      {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
      {state.kind === 'error' && <p class="alert error">{state.text}</p>}
      {state.kind === 'link' &&
        (state.url ? (
          <>
            <p>{T.linkNote}</p>
            <a class="pill-btn primary" href={state.url}>
              {T.complete}
            </a>
          </>
        ) : (
          <p class="alert error">{T.network}</p>
        ))}
      {state.kind === 'parts' && state.parts.map(part => <Part key={part.name} {...part} />)}
    </div>
  );
}
