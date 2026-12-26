import { create } from 'zustand';

import { S } from '@web/lib/akoste';

/** The signed-in account, as GET /accounts/me answers it to its own page. */
export type Me = {
  id: string;
  email: string;
  roles?: string[];
  language?: string;
  emailVerified?: boolean;
  twoFactor?: boolean;
  termsAccepted?: string;
};

type AccountState = {
  /** The token the page sends: the one kept, or the one a command answered after signing out every other session (ADR 155). */
  auth: string | null;
  me: Me | null;
  /** The token a command answered (two-factor sign-in turned on or off, the email changed), kept from then on. */
  renewed(done: { result?: unknown } | null): void;
  /** Reads the account again; a token no longer good goes to the sign-in. Answers whether it was read. */
  refresh(): Promise<boolean>;
};

/** My account's page (the site's former account.js): who is signed in, read once and again after each change, shared by every card of the page. */
export const useAccount = create<AccountState>((set, get) => ({
  auth: typeof window !== 'undefined' && window.Akoste ? S().token.get() : null,
  me: null,
  renewed: done => {
    const token = (done?.result as { token?: string } | undefined)?.token;
    if (token) {
      S().token.set(token);
      set({ auth: token });
    }
  },
  refresh: async () => {
    const r = await S().call<Me>('/accounts/me', { auth: get().auth });
    if (r.status !== 200 || !r.data) {
      S().token.clear();
      location.href = '../login/' + S().keep;
      return false;
    }
    const me = r.data;
    document.documentElement.classList.toggle('is-host', (me.roles || []).includes('host'));
    set({ me });
    return true;
  },
}));

/** Six digits are the authenticator app's code; anything else is a recovery code. */
export function secondProof(value: unknown): { code?: string; recoveryCode?: string } {
  const v = String(value || '')
    .trim()
    .replace(/\s+/g, '');
  if (!v) return {};
  return /^[0-9]{6}$/.test(v) ? { code: v } : { recoveryCode: v };
}

/**
 * Each card of the account page folds under its title (Identité open); a card is opened by the address's fragment (#terms,
 * #professional…), and by what is left to do in it.
 */
export function unfold(key: string, scroll = false): boolean {
  const card = document.querySelector<HTMLDetailsElement>(`details.fold[data-fold="${CSS.escape(key)}"]`);
  if (!card || card.closest('[hidden]')) return false;
  card.open = true;
  if (scroll) card.scrollIntoView({ block: 'start' });
  return true;
}

export const unfoldFromAddress = (): boolean =>
  location.hash.length > 1 && unfold(decodeURIComponent(location.hash.slice(1)), true);

/** `text` with each `{name}` replaced by its value, a name without one by nothing (account.js's `fill`). */
export const fillIn = (text: string, values: Record<string, string | number | undefined>): string =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
