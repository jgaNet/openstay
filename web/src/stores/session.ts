import { create } from 'zustand';

import { S, toLogin } from '@web/lib/akoste';

/**
 * Who is signed in on this device: the token api.js keeps (`akoste.token`). The pages read it here, and sign out through it, so that
 * every component that depends on it is drawn again.
 */
type SessionState = {
  token: string | null;
  signIn(token: string): void;
  signOut(goToLogin?: boolean): void;
};

export const useSession = create<SessionState>(set => ({
  token: typeof window !== 'undefined' && window.Akoste ? S().token.get() : null,
  signIn: token => {
    S().token.set(token);
    set({ token });
  },
  signOut: (goToLogin = true) => {
    S().token.clear();
    set({ token: null });
    if (goToLogin) toLogin();
  },
}));
