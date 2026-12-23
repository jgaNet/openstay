/*
 * What every Akoste view shares (ADR 135), inlined in each view when the server reads it, so that a view stays one document that
 * loads nothing: the bridge with the host (JSON-RPC 2.0 over postMessage, the MCP Apps protocol of 2026-01-26), the host's context
 * (theme, locale, style variables, display modes), what a tool answered or the rule that refused it, asking a tool again through
 * the host, the frame's height, elements built from text only, amounts in their currency, and the photo gallery.
 *
 * A view calls akosteView({ appName, tool, texts, argsOf, render }) once; `render(data, kit)` draws what the tool answered.
 * `tool` is the tool a refresh asks again: its name, or a function of the answer and the input when one view renders several tools.
 * Nothing here holds a credential or reaches the network: the host forwards a tools/call on the person's connection.
 */
'use strict';

globalThis.akosteView = function akosteView({
  appName,
  tool,
  texts,
  argsOf,
  render,
  isAnswer = data => data && typeof data.id === 'string',
}) {
  const PROTOCOL_VERSION = '2026-01-26';
  const root = document.documentElement;
  const app = document.getElementById('app');
  let locale = navigator.language || 'fr';
  let t = texts[locale.startsWith('en') ? 'en' : 'fr'];
  let data = null;
  let toolInput = {};
  let inputKnown = false; // the tool's arguments, once a source gave them: the host's notification, ChatGPT's alias or a read
  let displayModes = [];
  let displayMode = 'inline';
  let hostCapabilities = {};
  // What the person did in the view (a stage opened, a detail unfolded), kept by the host with this instance of the view so that it
  // comes back as it was left; and what the conversation should know of the thing a button asks about (its ids), told to the model.
  let viewState = {};
  let stateKnown = false;
  let about = null;
  let pendingFocus = null; // where the focus was when a read began, given back when it is drawn
  let nextId = 1;
  const pending = new Map();

  // ---- The bridge: from the parent frame only. ----
  const send = message => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  /** A request to the host; with `timeout`, one the host never answers fails after it instead of waiting for ever. */
  const request = (method, params, timeout) =>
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
  const notify = (method, params = {}) => send({ method, params });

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
  function inset(insets) {
    if (!insets || typeof insets !== 'object') return;
    for (const side of ['top', 'right', 'bottom', 'left'])
      if (Number.isFinite(insets[side])) root.style.setProperty(`--os-inset-${side}`, `${Math.max(0, insets[side])}px`);
  }

  /** The mode the view is shown in, on the page: the full screen fills the frame and keeps clear of the host's controls. */
  function displayed(mode) {
    const back = displayMode === 'fullscreen' && mode !== 'fullscreen';
    displayMode = mode;
    root.dataset.display = mode;
    if (back) {
      lastHeight = 0;
      requestAnimationFrame(() => resized());
    }
  }

  function applyContext(context) {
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
  function given(args) {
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
  function restore(state) {
    stateKnown = true;
    viewState = { ...state };
    if (data) draw();
  }

  /**
   * Keeps what the person did in the view (`patch` merged into the state), so that the view comes back as it was left when the
   * conversation is opened again. The state is the view's own, never sent anywhere else; a host that keeps none loses it, and the
   * view then opens as it would the first time.
   */
  function remember(patch) {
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
  async function tell(context) {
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
  const textOf = result => result && result.content && result.content[0] && result.content[0].text;
  function parsed(text) {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }
  function receive(result, { refreshed = false } = {}) {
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
  async function read(args) {
    if (!args) return;
    // The control the person used, before a disabled button lets the focus go: the drawing that follows gives it back.
    pendingFocus = focused();
    const button = document.getElementById('refresh');
    if (button) {
      button.disabled = true;
      button.textContent = t.refreshing;
    }
    app.setAttribute('aria-busy', 'true');
    try {
      const name = typeof tool === 'function' ? tool(data, toolInput) : tool;
      const answer = await request('tools/call', { name, arguments: args }, READ_TIMEOUT);
      if (!(answer && answer.isError)) {
        toolInput = args;
        inputKnown = true;
      }
      receive(answer, { refreshed: true });
    } catch (error) {
      renderNotice('error', `${t.failed} ${(error && error.message) || ''}`);
    }
  }

  /**
   * Reads another tool of the server through the host, beside the one the view renders (the names of the listings a dashboard
   * counts): the same caller, the same scopes as the model's call. Answers what it answered, or null when it was refused or the
   * host did not pass the call on, or did not answer it in time; the view then shows what it has without it.
   */
  async function call(name, args = {}) {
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
  async function command(name, args) {
    try {
      const answer = await request('tools/call', { name, arguments: args });
      if (answer && answer.isError)
        return { refusal: parsed(textOf(answer)) || { error: 'Failed', message: t.failed } };
      return { data: (answer && (answer.structuredContent || parsed(textOf(answer)))) || {} };
    } catch (error) {
      return { refusal: { error: 'Failed', message: (error && error.message) || t.failed } };
    }
  }

  /** Full screen, or back from it; with `mode`, that mode (the picture-in-picture a host offers, the full screen asked for). */
  async function fullscreen(mode) {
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

  // ---- Elements built from text, never from markup in the answer. ----
  const el = (tag, attributes = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of children.flat()) if (child) node.append(child);
    return node;
  };
  /** The children given, less the empty ones: replaceChildren would write `null` as text. */
  const fill = (node, ...children) => node.replaceChildren(...children.flat().filter(Boolean));

  function money(minor, currency = 'EUR') {
    try {
      const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
      return format.format(minor / 10 ** format.resolvedOptions().maximumFractionDigits);
    } catch {
      return `${minor} ${currency}`;
    }
  }

  /** A score, one decimal, as the person's language writes it (4,8 in French). */
  const score = value =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

  function bytes(size) {
    const units = locale.startsWith('en') ? ['B', 'KB', 'MB'] : ['o', 'Ko', 'Mo'];
    let value = size;
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
      value /= 1000;
      unit++;
    }
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit ? 1 : 0 }).format(value)} ${units[unit]}`;
  }

  function renderLoading() {
    app.setAttribute('aria-busy', 'true');
    fill(
      app,
      el('div', { class: 'skeleton', style: 'aspect-ratio: 3 / 2' }),
      el('p', { class: 'muted', text: t.loading }),
    );
  }

  function renderNotice(kind, text) {
    app.setAttribute('aria-busy', 'false');
    const notice = el('p', { class: `notice ${kind}`, role: kind === 'error' ? 'alert' : 'status', text });
    if (data) {
      app.querySelector('.notice.error')?.remove();
      app.prepend(notice);
      const button = document.getElementById('refresh');
      if (button) {
        button.disabled = false;
        button.textContent = t.refresh;
      }
    } else {
      fill(
        app,
        notice,
        argsOf(null, toolInput) ? el('button', { type: 'button', onclick: refresh, text: t.refresh }) : null,
      );
    }
    resized();
  }

  /** The bar under a view: refresh, full screen where the host offers it, and the line a screen reader reads. */
  function toolbar(...extra) {
    return el(
      'footer',
      { class: 'toolbar' },
      el('button', { type: 'button', id: 'refresh', onclick: refresh, text: t.refresh }),
      displayModes.includes('fullscreen')
        ? el('button', {
            type: 'button',
            id: 'fullscreen',
            onclick: () => fullscreen(),
            text: displayMode === 'fullscreen' ? t.exitFullscreen : t.fullscreen,
          })
        : null,
      extra,
      el('span', { id: 'status', class: 'sr-only', role: 'status' }),
    );
  }

  function status(text) {
    const live = document.getElementById('status');
    if (live) live.textContent = text;
  }

  // ---- The gallery: the photos Akoste answered, lazily loaded; one that fails says so, and nothing replaces it. ----
  let shown = 0;
  function gallery(photos, title, { start } = {}) {
    if (!photos.length) return el('p', { class: 'notice warn', role: 'status', text: t.noPhotos });
    const failed = new Set();
    const stage = el('div', { class: 'stage' });
    const counter = el('span', { class: 'counter', 'aria-live': 'polite' });
    const warning = el('p', { class: 'notice warn', role: 'status', hidden: true });
    const thumbs = el('div', { class: 'thumbs', role: 'list', 'aria-label': t.gallery });
    const missing = (photo, label) =>
      el('div', { class: 'missing', role: 'img', 'aria-label': label, 'data-missing': photo.id, text: t.photoMissing });
    const image = (photo, index, eager) => {
      const img = el('img', {
        class: 'photo',
        src: photo.url,
        alt: `${t.photo(index + 1, photos.length)}${index === 0 ? ` (${t.cover})` : ''} – ${title}`,
        loading: eager ? 'eager' : 'lazy',
        decoding: 'async',
        referrerpolicy: 'no-referrer',
        'data-photo': photo.id,
      });
      img.addEventListener('error', () => {
        failed.add(photo.id);
        for (const each of document.querySelectorAll(`img[data-photo="${CSS.escape(photo.id)}"]`))
          each.replaceWith(missing(photo, `${t.photoMissing} (${index + 1})`));
        warning.hidden = false;
        warning.textContent = t.photosMissing(failed.size);
        resized();
      });
      img.addEventListener('load', resized, { once: true });
      return img;
    };
    // The frame is 3:2. A photo close to that shape fills it; any other (a portrait, a panorama) is shown whole, on a
    // blurred copy of itself, so that what the host framed is never cut (the stage's data-fit, read by the stylesheet).
    const FRAME = 3 / 2;
    const fit = img => {
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio > 0) stage.dataset.fit = Math.abs(Math.log(ratio / FRAME)) < 0.12 ? 'cover' : 'contain';
    };
    const backdrop = photo => {
      const img = el('img', {
        class: 'backdrop',
        src: photo.url,
        alt: '',
        'aria-hidden': 'true',
        decoding: 'async',
        referrerpolicy: 'no-referrer',
      });
      img.addEventListener('error', () => img.remove(), { once: true });
      return img;
    };
    const show = index => {
      shown = (index + photos.length) % photos.length;
      const photo = photos[shown];
      delete stage.dataset.fit;
      const main = failed.has(photo.id) ? null : image(photo, shown, true);
      if (main) {
        if (main.complete && main.naturalWidth) fit(main);
        else main.addEventListener('load', () => fit(main), { once: true });
      }
      fill(
        stage,
        main ? backdrop(photo) : null,
        main ?? missing(photo, t.photoMissing),
        counter,
        photos.length > 1
          ? el('button', {
              type: 'button',
              class: 'nav prev',
              'aria-label': t.previous,
              onclick: () => show(shown - 1),
              text: '‹',
            })
          : null,
        photos.length > 1
          ? el('button', {
              type: 'button',
              class: 'nav next',
              'aria-label': t.next,
              onclick: () => show(shown + 1),
              text: '›',
            })
          : null,
      );
      counter.textContent = t.photo(shown + 1, photos.length);
      for (const [i, thumb] of [...thumbs.children].entries())
        thumb.firstChild.setAttribute('aria-current', String(i === shown));
    };
    photos.forEach((photo, index) =>
      thumbs.append(
        el(
          'div',
          { role: 'listitem' },
          el(
            'button',
            {
              type: 'button',
              class: 'thumb',
              'aria-label': t.photo(index + 1, photos.length),
              onclick: () => show(index),
            },
            image(photo, index, false),
          ),
        ),
      ),
    );
    const section = el(
      'section',
      { class: 'gallery', 'aria-label': t.gallery, tabindex: '0' },
      stage,
      photos.length > 1 ? thumbs : null,
      warning,
    );
    section.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        show(shown - 1);
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        show(shown + 1);
      }
    });
    section.show = show;
    show(Math.min(start ?? shown, photos.length - 1));
    return section;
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
  async function message(text, context) {
    const button = pressed();
    if (button) button.disabled = true;
    if (displayMode === 'fullscreen') await inline();
    if (context && typeof context === 'object') await tell(context);
    const sent = await post(text);
    if (button) settle(button, sent);
    return sent;
  }

  async function post(text) {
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
  let lastPress = null;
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
  function settle(button, sent) {
    if (!sent || !button.isConnected) {
      button.disabled = false;
      return;
    }
    const label = button.textContent;
    button.textContent = t.sent || (locale.startsWith('en') ? 'Sent ↓' : 'Envoyé ↓');
    button.dataset.sent = '';
    setTimeout(() => {
      if (!button.isConnected) return;
      button.textContent = label;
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
  async function openLink(url) {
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

  // ---- A listing as a card (ListingCard): its cover, what names it, what it costs a night; host text as text. ----
  function card(listing, { onOpen, eager = false } = {}) {
    const photos = Array.isArray(listing.photos) ? listing.photos : [];
    const cover = photos[0];
    const figure = el('div', { class: 'card-cover' });
    if (cover) {
      const img = el('img', {
        src: cover.url,
        alt: `${t.coverOf} – ${listing.title}`,
        // The first covers load at once: a lazy image in a frame the host sizes after it renders may never be asked for.
        loading: eager ? 'eager' : 'lazy',
        decoding: 'async',
        referrerpolicy: 'no-referrer',
        'data-photo': cover.id,
      });
      img.addEventListener('error', () =>
        img.replaceWith(
          el('div', {
            class: 'missing',
            role: 'img',
            'aria-label': t.photoMissing,
            'data-missing': cover.id,
            text: t.photoMissing,
          }),
        ),
      );
      img.addEventListener('load', resized, { once: true });
      figure.append(img);
    } else {
      figure.append(el('div', { class: 'missing', role: 'img', 'aria-label': t.noCover, text: t.noCover }));
    }
    if (photos.length > 1) figure.append(el('span', { class: 'counter', text: t.photoCount(photos.length) }));
    const indicative =
      listing.indicative && listing.indicative.currency !== listing.currency ? listing.indicative : null;
    const badges = [
      listing.example ? el('span', { class: 'badge', 'data-status': 'draft', text: t.exampleBadge }) : null,
      listing.verified ? el('span', { class: 'badge', 'data-status': 'published', text: t.verified }) : null,
      listing.bookingMode === 'request' && t.onRequest
        ? el('span', { class: 'badge', 'data-mode': 'request', text: t.onRequest })
        : null,
    ].filter(Boolean);
    return el(
      'article',
      { class: 'card', 'data-listing': listing.id, 'aria-labelledby': `title-${listing.id}` },
      figure,
      el(
        'div',
        { class: 'card-body' },
        el('h3', { id: `title-${listing.id}`, text: listing.title }),
        el('p', { class: 'muted', text: [listing.city, listing.country].filter(Boolean).join(', ') }),
        el(
          'p',
          { class: 'muted' },
          [
            t.guests(listing.capacity),
            listing.rating ? t.rating(score(listing.rating.overall), listing.rating.count) : t.noRating,
          ].join(' · '),
        ),
        badges.length ? el('div', { class: 'row' }, badges) : null,
        el(
          'p',
          { class: 'card-price' },
          el('strong', { text: money(listing.nightlyPrice, listing.currency) }),
          ' ',
          el('span', { class: 'muted', text: t.perNight }),
          indicative
            ? el('span', {
                class: 'muted',
                text: ` (${t.about} ${money(indicative.nightlyPrice, indicative.currency)})`,
              })
            : null,
        ),
        listing.cleaningFee
          ? el('p', { class: 'muted', text: t.plusCleaning(money(listing.cleaningFee, listing.currency)) })
          : null,
        onOpen
          ? el('button', {
              type: 'button',
              class: 'card-open',
              'aria-describedby': `title-${listing.id}`,
              onclick: () => onOpen(listing),
              text: t.open,
            })
          : null,
      ),
    );
  }

  const kit = {
    el,
    fill,
    money,
    score,
    bytes,
    gallery,
    card,
    message,
    openLink,
    read,
    call,
    command,
    toolbar,
    status,
    remember,
    fullscreen,
    get state() {
      return viewState;
    },
    get displayModes() {
      return displayModes;
    },
    get t() {
      return t;
    },
    get displayMode() {
      return displayMode;
    },
    get input() {
      return toolInput;
    },
  };

  function draw({ before = data, refreshed = false } = {}) {
    app.setAttribute('aria-busy', 'false');
    const focus = pendingFocus || focused();
    pendingFocus = null;
    render(data, kit, { before, refreshed });
    kept();
    if (focus) {
      const again = app.querySelector(focus);
      if (again && again !== document.activeElement) again.focus({ preventScroll: true });
    }
    resized();
  }

  /** The details the person unfolded (`data-keep` names each), unfolded again when the view is drawn, and kept as they change. */
  function kept() {
    const open = new Set(Array.isArray(viewState.open) ? viewState.open : []);
    for (const details of app.querySelectorAll('details[data-keep]')) {
      const key = details.dataset.keep;
      if (open.has(key)) details.open = true;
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
  function focused() {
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
};
