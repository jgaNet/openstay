import { PassportElement, PassportSnapshot, TravelPreferences } from './TravellerPassport';

/** A passport as it is stored, read for a screen: never the aggregate. */
export type PassportRecordView = Omit<PassportSnapshot, 'version'>;

/** A stamp: one stay the traveller completed, with the city and the country of its listing and the month it ended. */
export interface StampView {
  bookingId: string;
  city: string;
  /** ISO 3166-1 alpha-2, or null when the listing is no longer read. */
  country: string | null;
  /** The month the stay ended, `YYYY-MM`. */
  month: string;
  /** The appreciation its host gave the traveller (ADR 146), once published, or `null`. */
  appreciation: string | null;
}

/**
 * The welcome stamp (ADR 145): the first stamp of every passport, dated the day it was stamped — the day the account signed up, or for
 * an account made before the stamp, the day it was given — `YYYY-MM-DD`. It is no stay: it says how long the account has been with
 * Port Ouvert at most, and a host always sees it, like the visas. Null for the moment an account made before it is not stamped yet.
 */
export type WelcomeView = { on: string } | null;

/** The checks the account passed, shown as visas: derived from the account, never declared (ADR 145). */
export interface VisasView {
  emailVerified: boolean;
  twoFactor: boolean;
}

/** The photo of a passport, as a reader reaches it: its id, and the address of its bytes. */
export interface PassportPhotoView {
  id: string;
  url: string;
}

/**
 * A passport as its own traveller reads it (GetMyPassport): every element, which of them a host sees, the visas, the stamps, the
 * month of the first stay (`since`, null before any) and the preferences. `opened` is false for an account that never changed it.
 */
export interface MyPassportView {
  accountId: string;
  opened: boolean;
  firstName: string;
  lastName: string;
  presentation: string;
  languages: string[];
  city: string;
  photo: PassportPhotoView | null;
  shown: PassportElement[];
  visas: VisasView;
  welcome: WelcomeView;
  stamps: StampView[];
  since: string | null;
  preferences: TravelPreferences | null;
}

/**
 * A passport as a host reads it (GetTravellerPassport): the name as the first name and the initial of the last, and the visas,
 * always, and the welcome stamp; each other element only when its traveller chose to show it, absent otherwise. Never the
 * preferences.
 */
export interface TravellerPassportView {
  accountId: string;
  name: string | null;
  visas: VisasView;
  welcome: WelcomeView;
  photo?: PassportPhotoView;
  presentation?: string;
  languages?: string[];
  city?: string;
  since?: string | null;
  stamps?: StampView[];
}

/** The bytes of a passport photo, with their type. */
export interface PassportPhotoBytesView {
  type: string;
  bytes: Uint8Array;
}
