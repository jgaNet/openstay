import { create } from 'zustand';

import { S } from '@web/lib/akoste';

export type Stamp = { bookingId: string; city: string; country?: string; month?: string; appreciation?: string | null };

export type Passport = {
  accountId: string;
  name?: string | null;
  firstName?: string;
  lastName?: string;
  presentation?: string;
  languages: string[];
  city?: string;
  since?: string | null;
  shown?: string[];
  visas: { emailVerified?: boolean; twoFactor?: boolean };
  photo?: { url?: string; dataUrl?: string } | null;
  stamps: Stamp[];
  welcome?: { on: string } | null;
  preferences?: { adults: number; children: number; pet: boolean; settings: string[]; currency: string | null } | null;
};

export type Rating = { average: number; count: number } | null;

type PassportState = {
  passport: Passport | null;
  photoUrl: string | null;
  rating: Rating;
  /** Holds what was read (GET /accounts/me/passport, or a traveller's), with its photo and its hosts' rating. */
  take(passport: Passport, auth: string): Promise<void>;
};

/**
 * The passport the page shows (the site's former passport.js, ADR 145): the traveller's own, or the one a host reads; its photo, which is never
 * at a public address (answered inline, or its bytes read with the token), and the hosts' rating of its traveller.
 */
export const usePassport = create<PassportState>((set, get) => ({
  passport: null,
  photoUrl: null,
  rating: null,
  take: async (passport, auth) => {
    const was = get().photoUrl;
    if (was && was.startsWith('blob:')) URL.revokeObjectURL(was);
    const photo = async (): Promise<string | null> => {
      if (!passport.photo) return null;
      if (passport.photo.dataUrl) return passport.photo.dataUrl;
      // A path of the API, never an address: the token goes to the API only.
      if (!/^\/(?!\/)/.test(String(passport.photo.url))) return null;
      const response = await fetch(S().api + String(passport.photo.url), {
        headers: { authorization: 'Bearer ' + auth },
      });
      return response.ok ? URL.createObjectURL(await response.blob()) : null;
    };
    const rating = async (): Promise<Rating> => {
      const r = await S().call<{ rating?: number }[]>(
        '/accounts/' + encodeURIComponent(passport.accountId) + '/guest-reviews',
        { auth },
      );
      const list =
        r.status === 200 && Array.isArray(r.data) ? r.data.filter(each => typeof each.rating === 'number') : [];
      return list.length
        ? { average: list.reduce((n, each) => n + (each.rating as number), 0) / list.length, count: list.length }
        : null;
    };
    const [photoUrl, rated] = await Promise.all([photo(), rating()]);
    set({ passport, photoUrl, rating: rated });
  },
}));
