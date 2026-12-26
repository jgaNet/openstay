/**
 * The site's client of the Akoste API (web/static/api.js), as the React pages read it. api.js stays the one client both versions of the
 * site load, as a classic script before the page: it says where the API is, keeps the token, calls the API and follows an
 * operation (ADR 231). Nothing here calls the API another way.
 */

export type Answer<T = unknown> = { status: number; data: T | null };

export type CallOptions = {
  method?: string;
  body?: unknown;
  auth?: string | null;
  raw?: Blob | ArrayBuffer | Uint8Array;
  language?: string;
};

export type Outcome = {
  status: 'SUCCESS' | 'ERROR' | 'PENDING' | string;
  result?: unknown;
  error?: string;
  message?: string;
};

export interface AkosteClient {
  api: string | null;
  demo: boolean;
  keep: string;
  local: boolean;
  params: URLSearchParams;
  root: URL;
  followable(value: unknown): string | null;
  token: { get(): string | null; set(value: string): void; clear(): void };
  call<T = unknown>(path: string, options?: CallOptions): Promise<Answer<T>>;
  callKept<T = unknown>(path: string, options?: CallOptions): Promise<Answer<T>>;
  settled(operationId: string, auth?: string | null, deadlineMs?: number): Promise<Outcome>;
  money(minor: number, currency: string, locale: string): string;
  day(iso: string, locale: string): string;
  when(iso: string, locale: string): string;
  esc(text: unknown): string;
  // The rest of api.js, read as it is by the pages that need it.
  [name: string]: unknown;
}

/** The words of the page, in its language: the dictionary the document carries (`window.AKOSTE_UI`). */
export type Words = Record<string, any> & { locale: string; errors?: Record<string, string> };

declare global {
  interface Window {
    Akoste: AkosteClient;
    AKOSTE_UI: Words;
  }
}

export const S = (): AkosteClient => window.Akoste;
export const words = (): Words => window.AKOSTE_UI;
export const lang = (): 'fr' | 'en' => (document.documentElement.lang === 'en' ? 'en' : 'fr');

/** `text` with each `{name}` replaced by its value. */
export const fill = (text: string, values: Record<string, string | number>): string =>
  Object.entries(values).reduce((said, [name, value]) => said.split(`{${name}}`).join(String(value)), text);

/** The address of a page of the site, from its root (`notifications/`, `/en/host/`), as the site's links write it. */
export const pageOf = (path: string): string => new URL(String(path || '').replace(/^\/+/, ''), S().root).href;

/** Goes to the sign-in page, keeping what the URL kept (`?api=` on a local try). */
export const toLogin = (): void => {
  location.href = new URL('login/', relativeRoot()).href + S().keep;
};

/** The site's root as the document sees it: its own `../` to the root, for the language it is in. */
function relativeRoot(): URL {
  const base = document.querySelector('header.bar')?.getAttribute('data-root') ?? './';
  return new URL(base, location.href);
}
