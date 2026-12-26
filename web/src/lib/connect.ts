/**
 * The /connect page's data, as the site keeps it (web/static/connect-registry.js → window.AkosteConnectRegistry, web/static/connect-i18n.js →
 * window.AkosteConnectI18n): both stay loaded as they are, data the unit tests read in Node too; the page draws whatever they list.
 * And what the page tells the outside: an analytics event (`akoste:analytics`), and its live region (`#connect-announcer`).
 */

export type ConnectConfig = { mcpUrl: string; chatgptAppUrl?: string; connectorName?: string };
export type Integration = {
  id: string;
  name: string;
  vendor: string;
  documentationUrl?: string;
  setupUrl?: string;
  manualSetupAvailable: boolean;
  generic?: boolean;
  status: 'available' | 'manual_setup' | 'coming_soon' | 'unavailable';
  installUrl?: string;
};
export type Prompt = { id: string; audience: 'traveller' | 'host'; tools: string[]; signIn?: boolean };
export type Registry = {
  configFrom(doc: Document): ConnectConfig;
  resolveAll(config: ConnectConfig): Integration[];
  availablePrompts(): Prompt[];
  protectedResourceUrl(mcpUrl: string): string | null;
};
export type IntegrationWords = {
  name?: string;
  description?: string;
  action?: string;
  actionNote?: string;
  pendingNote?: string;
  comingSoonNote?: string;
  requirements?: string;
  steps?: string[];
};
export type ConnectWords = Record<string, any> & {
  status: Record<string, string>;
  integrations: Record<string, IntegrationWords>;
  prompts: Record<string, string>;
  audiences: Record<string, string>;
};

declare global {
  interface Window {
    AkosteConnectRegistry?: Registry;
    AkosteConnectI18n?: Record<'fr' | 'en', ConnectWords>;
  }
}

/**
 * Says what happened as a DOM event, `akoste:analytics`, whose detail is { name, integration?, prompt? } and nothing else: no text
 * a person typed or copied, no identifier of the person; an install click is only a click.
 */
export function track(name: string, detail: { integration?: string; prompt?: string } = {}): void {
  try {
    window.dispatchEvent(new CustomEvent('akoste:analytics', { detail: { name, ...detail } }));
  } catch {
    /* an old browser without CustomEvent: nothing is collected */
  }
}

/** Says `message` in the page's live region, after a tick, so that a screen reader says the same message twice in a row. */
export function announce(message: string): void {
  const announcer = document.getElementById('connect-announcer');
  if (!announcer) return;
  announcer.textContent = '';
  setTimeout(() => (announcer.textContent = message), 30);
}
