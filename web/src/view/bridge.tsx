import { createContext, options, render, type ComponentChildren, type ComponentType } from 'preact';
import { useContext } from 'preact/hooks';

import { bytes, money, score } from '@web/lib/format';

/**
 * What every Akoste view shares (ADR 135, ADR 232), bundled in each view by `yarn views:build`, so that a view stays one document
 * that loads nothing: the bridge with the host (JSON-RPC 2.0 over postMessage, the MCP Apps protocol of 2026-01-26), the host's
 * context (theme, locale, style variables, display modes), what a tool answered or the rule that refused it, asking a tool again
 * through the host, the frame's height, amounts in their currency. The view itself is a component, drawn with the client's
 * components (web/src/components) from what the tool answered.
 *
 * A view calls akosteView({ appName, tool, texts, argsOf, View }) once; `View` draws what the tool answered, with the kit.
 * `tool` is the tool a refresh asks again: its name, or a function of the answer and the input when one view renders several tools.
 * Nothing here holds a credential or reaches the network: the host forwards a tools/call on the person's connection.
 */

/** The words every view's texts carry, beside its own. */
export interface ViewTexts {
  loading: string;
  refreshing: string;
  refresh: string;
  refreshed?: string;
  fullscreen?: string;
  exitFullscreen?: string;
  refused: string;
  failed: string;
  cancelled: string;
  colon: string;
  sent?: string;
}

export type Refusal = { error: string; message?: string; [key: string]: unknown };

export interface Kit<T = any, W extends ViewTexts = any> {
  t: W;
  locale: string;
  input: Record<string, any>;
  state: Record<string, any>;
  displayMode: string;
  displayModes: string[];
  /** A read through the host is under way: the toolbar's button says so. */
  reading: boolean;
  money(minor: number, currency?: string): string;
  score(value: number): string;
  bytes(size: number): string;
  message(text: string, context?: Record<string, unknown>): Promise<boolean>;
  openLink(url: string): Promise<boolean>;
  refresh(): Promise<void>;
  read(args: Record<string, unknown> | null | undefined): Promise<void>;
  call<R = any>(name: string, args?: Record<string, unknown>): Promise<R | null>;
  command<R = any>(name: string, args: Record<string, unknown>): Promise<{ data?: R; refusal?: Refusal }>;
  status(text: string): void;
  remember(patch: Record<string, unknown>): void;
  fullscreen(mode?: string): Promise<void>;
  resized(): void;
  /** The answer the view draws, as it is now. */
  data: T;
}

export interface ViewProps<T = any, W extends ViewTexts = any> {
  data: T;
  kit: Kit<T, W>;
  /** What the view showed before this answer, if anything. */
  before: T | null;
  /** Whether this answer came from a read the view made (a refresh, another month). */
  refreshed: boolean;
}

export interface ViewOptions<T, W extends ViewTexts> {
  appName: string;
  tool: string | ((data: T | null, input: Record<string, any>) => string);
  texts: { fr: W; en: W };
  argsOf: (data: T | null, input: Record<string, any>) => Record<string, unknown> | null | undefined;
  isAnswer?: (data: any) => boolean;
  View: ComponentType<ViewProps<T, W>>;
  /** What the view draws while nothing is answered yet; the skeleton and the loading words otherwise. */
  Loading?: ComponentType<{ t: W }>;
}

const KitContext = createContext<Kit | null>(null);

/** The kit of the view being drawn, for a component deep in it (the toolbar). */
export function useKit<T = any, W extends ViewTexts = any>(): Kit<T, W> {
  const kit = useContext(KitContext);
  if (!kit) throw new Error('useKit: outside a view');
  return kit as Kit<T, W>;
}

declare global {
  interface Window {
    openai?: any;
  }
}

// A view's effects run as soon as it is drawn (a microtask), not after the next frame, as the client's pages do (web/src/mount.tsx).
options.requestAnimationFrame = callback => queueMicrotask(callback);

export function akosteView<T, W extends ViewTexts>({
  appName,
  tool,
  texts,
  argsOf,
  View,
  Loading,
  isAnswer = answer => answer && typeof answer.id === 'string',
}: ViewOptions<T, W>): void {
  const PROTOCOL_VERSION = '2026-01-26';
  const root = document.documentElement;
  const app = document.getElementById('app')!;
  let locale = navigator.language || 'fr';
  let t: W = texts[locale.startsWith('en') ? 'en' : 'fr'];
  let data: T | null = null;
  let toolInput: Record<string, any> = {};
  let inputKnown = false; // the tool's arguments, once a source gave them: the host's notification, ChatGPT's alias or a read
  let displayModes: string[] = [];
  let displayMode = 'inline';
  let hostCapabilities: Record<string, any> = {};
  // What the person did in the view (a stage opened, a detail unfolded), kept by the host with this instance of the view so that it
  // comes back as it was left; and what the conversation should know of the thing a button asks about (its ids), told to the model.
  let viewState: Record<string, any> = {};
  let stateKnown = false;
  let about: Record<string, unknown> | null = null;
  let pendingFocus: string | null = null; // where the focus was when a read began, given back when it is drawn
  let reading = false;
  let notice: { kind: string; text: string } | null = null;
  let nextId = 1;
  const pending = new Map<number, { resolve: (value: any) => void; reject: (reason: any) => void }>();

  // ---- The bridge: from the parent frame only. ----
  const send = (message: Record<string, unknown>) => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  /** A request to the host; with `timeout`, one the host never answers fails after it instead of waiting for ever. */
  const request = (method: string, params: unknown, timeout?: number): Promise<any> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      send({ id, method, params });
      if (timeout)
        setTimeout(() => {
          if (!pending.delete(id)) return;
          reject(new Error(`${method}: no answer`));
        }, timeout);
    });
  /** How long a read through the host may wait for its answer: a host that does not pass the call on never answers it. */
  const READ_TIMEOUT = 30_000;
  const notify = (method: string, params: unknown = {}) => send({ method, params });

  window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    const message = event.data;
    if (!message || message.jsonrpc !== '2.0') return;
    if (message.id !== undefined && !message.method) {
      const waiting = pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      if (message.error) waiting.reject(message.error);
      else waiting.resolve(message.result);
      return;
    }
    switch (message.method) {
      case 'ui/notifications/tool-input':
        given((message.params && message.params.arguments) || {});
        break;
      case 'ui/notifications/tool-result':
        receive(message.params);
        break;
      case 'ui/notifications/tool-cancelled':
        renderNotice('warn', t.cancelled);
        break;
      case 'ui/notifications/host-context-changed':
        applyContext(message.params || {});
        break;
      case 'ui/resource-teardown':
        send({ id: message.id, result: {} });
        break;
      default:
        if (message.id !== undefined) send({ id: message.id, error: { code: -32601, message: 'Method not found' } });
    }
  });

  /**
   * Where the host's own controls cover the frame (its safe area): MCP Apps' `safeAreaInsets`, ChatGPT's `safeArea.insets`, in pixels.
   * They become the page's padding, so that nothing the view draws is under the host's buttons or its message field (ADR 226).
   */
  function inset(insets: any) {
    if (!insets || typeof insets !== 'object') return;
    for (const side of ['top', 'right', 'bottom', 'left'])
      if (Number.isFinite(insets[side])) root.style.setProperty(`--os-inset-${side}`, `${Math.max(0, insets[side])}px`);
  }

  /** The mode the view is shown in, on the page: the full screen fills the frame and keeps clear of the host's controls. */
  function displayed(mode: string) {
    const back = displayMode === 'fullscreen' && mode !== 'fullscreen';
    displayMode = mode;
    root.dataset.display = mode;
    if (back) {
      lastHeight = 0;
      requestAnimationFrame(() => resized());
    }
  }

  function applyContext(context: any) {
    inset(context.safeAreaInsets);
    if (context.theme === 'light' || context.theme === 'dark') root.dataset.theme = context.theme;
    const variables = context.styles && context.styles.variables;
    if (variables)
      for (const [name, value] of Object.entries(variables))
        if (name.startsWith('--') && typeof value === 'string') root.style.setProperty(name, value);
    if (Array.isArray(context.availableDisplayModes)) displayModes = context.availableDisplayModes;
    if (typeof context.displayMode === 'string') displayed(context.displayMode);
    if (!stateKnown && context.viewState && typeof context.viewState === 'object') restore(context.viewState);
    if (typeof context.locale === 'string') {
      locale = context.locale;
      root.lang = locale.slice(0, 2);
      t = texts[locale.startsWith('en') ? 'en' : 'fr'];
    }
    if (data) draw();
  }

  /**
   * The tool's arguments, as the host gives them: what a view reads its range or its listing from. They may come after the answer
   * (a host is not held to an order between the two), and the view is then drawn again with them.
   */
  function given(args: Record<string, any>) {
    const changed = JSON.stringify(args) !== JSON.stringify(toolInput);
    toolInput = args;
    inputKnown = true;
    if (!data) renderLoading();
    else if (changed) draw();
  }

  /**
   * ChatGPT gives the frame the same things under its own names too (`window.openai.toolInput`, `toolOutput`, the compatibility
   * aliases it documents for MCP Apps), and tells it they changed with `openai:set_globals`. They are read only for what the
   * standard bridge has not given yet: the arguments before any notification or read, the answer before any result, so that a
   * view shows what was answered wherever the host gives it, and a read the person made is never undone by an older alias.
   */
  function fromOpenAi() {
    const openai = window.openai;
    if (!openai) return;
    inset(openai.safeArea && openai.safeArea.insets);
    if (typeof openai.displayMode === 'string') displayed(openai.displayMode);
    if (!inputKnown && openai.toolInput && typeof openai.toolInput === 'object') given(openai.toolInput);
    if (!stateKnown && openai.widgetState && typeof openai.widgetState === 'object') {
      const kept = openai.widgetState.privateContent;
      restore(kept && typeof kept === 'object' ? kept : openai.widgetState);
    }
    if (!data && openai.toolOutput && typeof openai.toolOutput === 'object')
      receive({ structuredContent: openai.toolOutput });
  }

  // ---- The view's state, kept by the host: ChatGPT's widget state, or MCP Apps' view state where the host offers it. ----
  function restore(state: Record<string, any>) {
    stateKnown = true;
    viewState = { ...state };
    if (data) draw();
  }

  /**
   * Keeps what the person did in the view (`patch` merged into the state), so that the view comes back as it was left when the
   * conversation is opened again. The state is the view's own, never sent anywhere else; a host that keeps none loses it, and the
   * view then opens as it would the first time.
   */
  function remember(patch: Record<string, unknown>) {
    viewState = { ...viewState, ...patch };
    stateKnown = true;
    keep();
  }

  function keep() {
    const openai = window.openai;
    if (openai && typeof openai.setWidgetState === 'function') {
      try {
        openai.setWidgetState(
          about ? { modelContent: about, privateContent: viewState } : { privateContent: viewState },
        );
      } catch {
        // The state is not kept: the view opens as new next time.
      }
      return;
    }
    if (hostCapabilities.viewState) request('ui/set-view-state', { state: viewState }, READ_TIMEOUT).catch(() => {});
  }

  /**
   * Tells the model what a message is about (the ids of the booking, the conversation, the listing), beside the message the person
   * reads: the message says it in words, and the model finds the thing by these ids rather than by its name. ChatGPT reads it from
   * the widget state's `modelContent`; MCP Apps from `ui/update-model-context`. A host that takes neither still has the words.
   */
  async function tell(context: Record<string, unknown>) {
    about = { view: appName, ...context };
    const openai = window.openai;
    if (openai && typeof openai.setWidgetState === 'function') return keep();
    try {
      await request(
        'ui/update-model-context',
        { content: [{ type: 'text', text: JSON.stringify(about) }], structuredContent: about },
        // A host that does not know the request answers at once that it does not; one that never answers holds the message a moment only.
        1000,
      );
    } catch {
      // The message says it in words.
    }
  }
  window.addEventListener('openai:set_globals', fromOpenAi, { passive: true });

  // ---- What the tool answered: the data, or the rule that refused it. ----
  const textOf = (result: any) => result && result.content && result.content[0] && result.content[0].text;
  function parsed(text: unknown) {
    try {
      return JSON.parse(text as string);
    } catch {
      return undefined;
    }
  }
  function receive(result: any, { refreshed = false } = {}) {
    if (result && result.isError) {
      const refusal = parsed(textOf(result)) || { error: 'Failed', message: t.failed };
      return renderNotice('error', `${t.refused}${t.colon}${refusal.error}. ${refusal.message || ''}`);
    }
    const answer = result && (result.structuredContent || parsed(textOf(result)));
    if (!isAnswer(answer)) return renderNotice('error', t.failed);
    const before = data;
    data = answer;
    draw({ before, refreshed });
  }

  // ---- Asking again, through the host: the same tool, held to the same caller and the same scopes as the model's call. ----
  async function refresh() {
    return read(argsOf(data, toolInput));
  }

  /**
   * Reads the view's tool with other arguments (another month of a calendar), through the host, as a refresh does: what it
   * answers replaces what the view shows, and the arguments become the input the view reads from.
   */
  async function read(args: Record<string, unknown> | null | undefined) {
    if (!args) return;
    // The control the person used, before a disabled button lets the focus go: the drawing that follows gives it back.
    pendingFocus = focused();
    reading = true;
    app.setAttribute('aria-busy', 'true');
    if (data) paint();
    try {
      const name = typeof tool === 'function' ? tool(data, toolInput) : tool;
      const answer = await request('tools/call', { name, arguments: args }, READ_TIMEOUT);
      if (!(answer && answer.isError)) {
        toolInput = args;
        inputKnown = true;
      }
      reading = false;
      receive(answer, { refreshed: true });
    } catch (error: any) {
      reading = false;
      renderNotice('error', `${t.failed} ${(error && error.message) || ''}`);
    }
  }

  /**
   * Reads another tool of the server through the host, beside the one the view renders (the names of the listings a dashboard
   * counts): the same caller, the same scopes as the model's call. Answers what it answered, or null when it was refused or the
   * host did not pass the call on, or did not answer it in time; the view then shows what it has without it.
   */
  async function call(name: string, args: Record<string, unknown> = {}) {
    try {
      const answer = await request('tools/call', { name, arguments: args }, READ_TIMEOUT);
      if (!answer || answer.isError) return null;
      return answer.structuredContent || parsed(textOf(answer)) || null;
    } catch {
      return null;
    }
  }

  /**
   * Runs a tool of the server that changes something (a photo's place, a photo removed), through the host, on the person's
   * gesture in the view: held to the same caller, scopes and rules as the model's call, and never one that runs on an approval
   * (ADR 100). Answers { data } with what the tool answered, or { refusal } with the rule that refused it, by its name.
   */
  async function command(name: string, args: Record<string, unknown>) {
    try {
      const answer = await request('tools/call', { name, arguments: args });
      if (answer && answer.isError)
        return { refusal: parsed(textOf(answer)) || { error: 'Failed', message: t.failed } };
      return { data: (answer && (answer.structuredContent || parsed(textOf(answer)))) || {} };
    } catch (error: any) {
      return { refusal: { error: 'Failed', message: (error && error.message) || t.failed } };
    }
  }

  /** Full screen, or back from it; with `mode`, that mode (the picture-in-picture a host offers, the full screen asked for). */
  async function fullscreen(mode?: string) {
    try {
      const answer = await request('ui/request-display-mode', {
        mode: typeof mode === 'string' ? mode : displayMode === 'fullscreen' ? 'inline' : 'fullscreen',
      });
      if (answer && typeof answer.mode === 'string') displayed(answer.mode);
      if (data) draw();
    } catch {
      // The host keeps the mode it has: nothing to say.
    }
  }

  /** Back from the full screen to the view's place in the conversation; a host that refuses keeps the mode it has. */
  async function inline() {
    try {
      const answer = await request('ui/request-display-mode', { mode: 'inline' });
      if (answer && typeof answer.mode === 'string') displayed(answer.mode);
      if (data) draw();
    } catch {
      // The message is sent all the same.
    }
  }

  // ---- The frame's height, told to the host as it changes. ----
  let lastHeight = 0;
  /**
   * Tells the host the height of what the view draws, so that its frame in the conversation is as high as that and no higher (ADR
   * 226). The page's own height is measured, never the document's scroll height: that is never less than the frame, so a frame made
   * high once (a first guess, a return from the full screen) stayed that high, the view's end followed by the host's black. In full
   * screen the host decides the frame's size, and nothing is said; back in its place, the view says its height again. ChatGPT is also
   * told the way it documents (`notifyIntrinsicHeight`).
   */
  function resized() {
    if (displayMode === 'fullscreen') return;
    const height = Math.ceil(document.body.getBoundingClientRect().height);
    if (height === lastHeight) return;
    lastHeight = height;
    notify('ui/notifications/size-changed', { width: Math.ceil(document.documentElement.scrollWidth), height });
    const openai = window.openai;
    if (openai && typeof openai.notifyIntrinsicHeight === 'function')
      try {
        openai.notifyIntrinsicHeight(height);
      } catch {
        // A host that refuses keeps the frame it has.
      }
  }
  if ('ResizeObserver' in window) new ResizeObserver(resized).observe(document.body);

  /**
   * Asks the host to send a message in the conversation, as if the person had typed it: what a view does when the person asks for
   * more than it shows, so that the model chooses the tool, with the person's connection and their approvals.
   *
   * Where ChatGPT hosts the view, it gives the frame its own bridge (`window.openai`), and its follow-up message is the way it
   * documents; elsewhere the request is MCP Apps' `ui/message`, whose content is a list of content blocks (`ContentBlock[]`, the
   * extension's types): a host that checks them refuses a lone block, and the button then did nothing. A refusal is either a
   * JSON-RPC error or a result that says `isError`; both are the request not passed on.
   *
   * The answer comes in the conversation, which the view cannot scroll: it lives in its own frame. So a view in full screen, which
   * hides the conversation, first goes back to its place in it; and ChatGPT is asked to scroll to the message (`scrollToBottom`,
   * which it documents), said rather than left to its default. Elsewhere the host decides where the conversation shows.
   *
   * The message is written for the person who reads it, in words, without ids; `context` carries the ids of what it is about, told
   * to the model beside it. The button the person pressed says the message left and rests a few seconds, so that a second press
   * does not ask twice while the answer is on its way.
   */
  async function message(text: string, context?: Record<string, unknown>) {
    const button = pressed();
    if (button) button.disabled = true;
    if (displayMode === 'fullscreen') await inline();
    if (context && typeof context === 'object') await tell(context);
    const sent = await post(text);
    if (button) settle(button, sent);
    return sent;
  }

  async function post(text: string) {
    const openai = window.openai;
    if (openai && typeof openai.sendFollowUpMessage === 'function') {
      try {
        await openai.sendFollowUpMessage({ prompt: text, scrollToBottom: true });
        return true;
      } catch {
        return false;
      }
    }
    try {
      const result = await request('ui/message', { role: 'user', content: [{ type: 'text', text }] });
      return !(result && result.isError);
    } catch {
      return false;
    }
  }

  // ---- The button that asked: pressed a moment ago (Safari does not focus a button on a click, so the click is what says it). ----
  let lastPress: { button: HTMLButtonElement; at: number } | null = null;
  document.addEventListener(
    'click',
    event => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      lastPress = button ? { button, at: Date.now() } : null;
    },
    true,
  );
  function pressed() {
    const press = lastPress;
    lastPress = null;
    return press && Date.now() - press.at < 1500 && press.button.isConnected ? press.button : null;
  }
  const RESTING = 4000;
  /**
   * The words of a button, changed in place: its one text, whose node the drawing keeps, so that a later drawing of the view leaves
   * the words it said, and the button says its own again once it has rested.
   */
  function say(button: HTMLButtonElement, words: string) {
    const only = button.childNodes.length === 1 && button.firstChild instanceof Text ? button.firstChild : null;
    if (only) only.data = words;
    else button.textContent = words;
  }
  function settle(button: HTMLButtonElement, sent: boolean) {
    if (!sent || !button.isConnected) {
      button.disabled = false;
      return;
    }
    const label = button.textContent ?? '';
    say(button, t.sent || (locale.startsWith('en') ? 'Sent ↓' : 'Envoyé ↓'));
    button.dataset.sent = '';
    setTimeout(() => {
      if (!button.isConnected) return;
      say(button, label);
      button.disabled = false;
      delete button.dataset.sent;
      // A disabled button lets the focus go: given back to it, unless the person has gone elsewhere meanwhile.
      if (document.activeElement === document.body) button.focus({ preventScroll: true });
    }, RESTING);
  }

  /**
   * Asks the host to open an address outside the conversation (a route on a map): ChatGPT's `openExternal` where it hosts the view,
   * elsewhere MCP Apps' `ui/open-link`. The view never navigates its own frame, which a host may forbid; the host says whether it
   * opened the address, and a refusal is either a JSON-RPC error or a result that says `isError`.
   */
  async function openLink(url: string) {
    const openai = window.openai;
    if (openai && typeof openai.openExternal === 'function') {
      try {
        await openai.openExternal({ href: url });
        return true;
      } catch {
        return false;
      }
    }
    try {
      const result = await request('ui/open-link', { url }, READ_TIMEOUT);
      return !(result && result.isError);
    } catch {
      return false;
    }
  }

  function status(text: string) {
    const live = document.getElementById('status');
    if (live) live.textContent = text;
  }

  const kit = (): Kit<T, W> => ({
    t,
    locale,
    input: toolInput,
    state: viewState,
    displayMode,
    displayModes,
    reading,
    data: data as T,
    money: (minor, currency = 'EUR') => money(minor, currency, locale),
    score: value => score(value, locale),
    bytes: size => bytes(size, locale),
    message,
    openLink,
    refresh,
    read,
    call,
    command,
    status,
    remember,
    fullscreen,
    resized,
  });

  // ---- Drawing: one tree, the view's, with the notice the last answer or read left above it. ----
  let drawn = false;
  function show(children: ComponentChildren, current: Kit<T, W>) {
    if (!drawn) {
      // The skeleton the document holds until the view draws.
      app.replaceChildren();
      drawn = true;
    }
    render(<KitContext.Provider value={current}>{children}</KitContext.Provider>, app);
  }

  function Skeleton({ t: words }: { t: W }) {
    return (
      <>
        <div class="skeleton" style="aspect-ratio: 3 / 2" />
        <p class="muted">{words.loading}</p>
      </>
    );
  }

  function renderLoading() {
    app.setAttribute('aria-busy', 'true');
    notice = null;
    const Shown = Loading ?? Skeleton;
    show(<Shown t={t} />, kit());
  }

  function Notice({ kind, text }: { kind: string; text: string }) {
    return (
      <p class={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
        {text}
      </p>
    );
  }

  let last: { before: T | null; refreshed: boolean } = { before: null, refreshed: false };
  function paint() {
    const current = kit();
    show(
      <>
        {notice ? <Notice {...notice} /> : null}
        <View data={data as T} kit={current} before={last.before} refreshed={last.refreshed} />
      </>,
      current,
    );
  }

  function renderNotice(kind: string, text: string) {
    app.setAttribute('aria-busy', 'false');
    notice = { kind, text };
    if (data) paint();
    else {
      const current = kit();
      show(
        <>
          <Notice kind={kind} text={text} />
          {argsOf(null, toolInput) ? (
            <button type="button" onClick={() => void refresh()}>
              {t.refresh}
            </button>
          ) : null}
        </>,
        current,
      );
    }
    resized();
  }

  function draw({ before = data, refreshed = false }: { before?: T | null; refreshed?: boolean } = {}) {
    app.setAttribute('aria-busy', 'false');
    const focus = pendingFocus || focused();
    pendingFocus = null;
    notice = null;
    last = { before, refreshed };
    paint();
    kept();
    if (focus) {
      const again = app.querySelector<HTMLElement>(focus);
      if (again && again !== document.activeElement) again.focus({ preventScroll: true });
    }
    resized();
  }

  /** The details the person unfolded (`data-keep` names each), unfolded again when the view is drawn, and kept as they change. */
  const watched = new WeakSet<HTMLDetailsElement>();
  function kept() {
    const open = new Set(Array.isArray(viewState.open) ? viewState.open : []);
    for (const details of app.querySelectorAll<HTMLDetailsElement>('details[data-keep]')) {
      const key = details.dataset.keep!;
      if (open.has(key)) details.open = true;
      if (watched.has(details)) continue;
      watched.add(details);
      details.addEventListener('toggle', () => {
        const now = new Set(Array.isArray(viewState.open) ? viewState.open : []);
        if (details.open) now.add(key);
        else now.delete(key);
        remember({ open: [...now] });
      });
    }
  }

  /**
   * Where the focus was before the view is drawn again, as a selector the new drawing answers (its id, or its first data attribute):
   * a keyboard or a screen reader stays on the control it was on, instead of falling back to the top of the page.
   */
  function focused(): string | null {
    const active = document.activeElement;
    if (!active || active === document.body || !app.contains(active)) return null;
    const tag = active.tagName.toLowerCase();
    if (active.id) return `#${CSS.escape(active.id)}`;
    const named = [...active.attributes].find(attribute => attribute.name.startsWith('data-'));
    return named ? `${tag}[${named.name}="${CSS.escape(named.value)}"]` : null;
  }

  // ---- Initialisation: the view says who it is, the host answers its context, then the view is ready. ----
  request('ui/initialize', {
    protocolVersion: PROTOCOL_VERSION,
    appInfo: { name: appName, version: '1.0.0' },
    appCapabilities: { availableDisplayModes: ['inline', 'fullscreen', 'pip'] },
  })
    .then(result => {
      if (result && result.hostCapabilities && typeof result.hostCapabilities === 'object')
        hostCapabilities = result.hostCapabilities;
      if (result && result.hostContext) applyContext(result.hostContext);
      notify('ui/notifications/initialized');
      fromOpenAi();
    })
    .catch(() => {
      notify('ui/notifications/initialized');
      fromOpenAi();
    });
  renderLoading();
  fromOpenAi();
}
