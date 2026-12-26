import { create } from 'zustand';

import { reason } from '@web/hooks/useCommand';
import { S, words, type Outcome } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useSession } from '@web/stores/session';

/**
 * The messages page (the site's former messages.js): the account's conversations, the one with the Akoste team (ADR 133) and, for an
 * administrator, the team's inbox (ADR 153), and the conversation the address names (`#<id>`, `#team`, `#inbox-<id>`), or a first
 * message about a listing (`?listing=<id>[&booking=<id>]`). The list and the conversation are drawn from here; what is masked,
 * refused or unread is the API's.
 */

export type Attachment = { id: string; name: string; size: number };
export type Message = {
  id: string;
  senderId?: string;
  fromTeam?: boolean;
  text: string;
  sentAt: string;
  attachments?: Attachment[];
  masked?: boolean;
};
export type Conversation = {
  id: string;
  listingId: string;
  travellerId: string;
  bookingId?: string | null;
  messages: Message[];
};
export type TeamConversation = { id: string; unread?: number; messages: Message[] };
export type InboxConversation = {
  id: string;
  accountId: string;
  email?: string | null;
  unread?: number;
  lastMessage?: { fromTeam: boolean; sentAt: string; text: string } | null;
  messages: Message[];
};
type Summary = { id: string; listingId: string; travellerId: string; lastMessageAt: string; unread?: number };
type Listing = { title?: string; city?: string } | null;

export type Row = { id: string; team: boolean; unread: number; lastMessageAt: string; name: string; other: string };
export type ListView =
  | { kind: 'none' }
  | { kind: 'failed' }
  | { kind: 'read'; selected: string; inbox: InboxConversation[] | null; rows: Row[]; toTeam: boolean };
export type Pane =
  | { kind: 'empty' }
  | { kind: 'loading' }
  | { kind: 'failed'; text: string }
  | { kind: 'conversation'; c: Conversation; title: string; other: string; booking: string | null }
  | { kind: 'team' }
  | { kind: 'inbox'; c: InboxConversation }
  | { kind: 'compose'; title: string; listingId: string; bookingId: string | null };

type MessagesState = {
  me: { id: string } | null;
  team: TeamConversation | null;
  list: ListView;
  pane: Pane;
  /** Bumped at each conversation opened: its composer and its report forms start anew. */
  opened: number;
  /** Bumped each time the messages are drawn again. */
  drawn: number;
  openId: string | null;
};

const INBOX = 'inbox-';
const POLL_MS = 15000;

export const useMessages = create<MessagesState>(() => ({
  me: null,
  team: null,
  list: { kind: 'none' },
  pane: { kind: 'empty' },
  opened: 0,
  drawn: 0,
  openId: null,
}));
const get = useMessages.getState;
const set = useMessages.setState;

let poll: ReturnType<typeof setInterval> | null = null;
let shownCount = 0;
let inboxAllowed = true; // asked until the API refuses it once
let inbox: InboxConversation[] | null = null; // the team's conversations, for an administrator; null for anyone else
const listings = new Map<string, Listing>();

const auth = () => S().token.get() ?? '';
const alert = () => useAlert.getState();
export const toLogin = () => {
  const next = location.pathname + location.search + location.hash;
  const keep = S().keep;
  location.href = '../login/' + (keep ? keep + '&' : '?') + 'next=' + encodeURIComponent(next);
};
const signedOut = () => (useSession.getState().signOut(false), toLogin());

async function whoAmI() {
  if (get().me) return get().me;
  const r = await S().call<{ id: string }>('/accounts/me', { auth: auth() });
  if (r.status === 401) return (signedOut(), null);
  set({ me: r.status === 200 ? r.data : null });
  return get().me;
}
async function listing(id: string): Promise<Listing> {
  if (!listings.has(id)) {
    const r = await S().call<Listing>('/listings/' + encodeURIComponent(id), { auth: auth() });
    listings.set(id, r.status === 200 && r.data ? r.data : null);
  }
  return listings.get(id) ?? null;
}
const listingName = (l: Listing) =>
  l ? `${l.title || words().aListing}${l.city ? ', ' + l.city : ''}` : words().aListing;
const otherSide = (c: { travellerId: string }) => {
  const me = get().me;
  return me && c.travellerId === me.id ? words().host : words().traveller;
};

/** A command, as api.js's `page().command` sends it: a refusal said in the alert box and answered null. */
async function command(path: string, options: { body?: unknown; raw?: ArrayBuffer }): Promise<Outcome | null> {
  const T = words();
  const accepted = await S().call<{ operationId?: string; error?: string }>(path, {
    method: 'POST',
    auth: auth(),
    ...options,
  });
  if (accepted.status === 401) return (useSession.getState().signOut(false), (location.href = '../login/' + S().keep), null); // prettier-ignore
  if (accepted.status === 200 || accepted.status === 201) return { status: 'SUCCESS', result: accepted.data };
  if (accepted.status !== 202) {
    alert().show('error', accepted.status === 400 ? T.badShape : reason(accepted.data?.error));
    return null;
  }
  const outcome = await S().settled(String(accepted.data?.operationId), auth());
  if (outcome.status === 'PENDING') return (alert().show('notice', T.stillPending), null);
  if (outcome.status !== 'SUCCESS') return (alert().show('error', reason(outcome.error)), null);
  return outcome;
}

// ---- routing ------------------------------------------------------------------------------------------------------
export async function route() {
  alert().hide();
  stopPolling();
  const id = decodeURIComponent(location.hash.replace(/^#/, ''));
  const about = S().params.get('listing');
  if (!(await whoAmI())) return set({ list: { kind: 'failed' } });
  await list(id);
  const team = get().team;
  if (id.startsWith(INBOX) && inbox) await openInbox(id.slice(INBOX.length));
  else if (id === 'team' || (id && team && team.id === id)) openTeam();
  else if (id) await open(id);
  else if (about) await compose(about, S().params.get('booking'));
  else closePane();
}

function closePane() {
  set({ openId: null, pane: { kind: 'empty' } });
}
export function startPolling() {
  stopPolling();
  poll = setInterval(() => {
    const openId = get().openId;
    if (!openId || document.hidden) return;
    if (openId === 'team') void refreshTeam();
    else if (openId.startsWith(INBOX)) void refreshInbox(openId);
    else void refresh(openId);
  }, POLL_MS);
}
export function stopPolling() {
  if (poll) clearInterval(poll);
  poll = null;
}

// ---- the list -----------------------------------------------------------------------------------------------------
async function list(chosen: string | null) {
  let selected = chosen ?? '';
  const [r, t, x] = await Promise.all([
    S().call<Summary[]>('/conversations/mine', { auth: auth() }),
    S().call<TeamConversation>('/team-conversation', { auth: auth() }),
    inboxAllowed ? S().call<InboxConversation[]>('/team-conversations', { auth: auth() }) : Promise.resolve(null),
  ]);
  if (r.status === 401) return signedOut();
  if (r.status !== 200 || !r.data) return set({ list: { kind: 'failed' } });
  const team = t.status === 200 && t.data && t.data.id ? t.data : null;
  set({ team });
  if (x && (x.status === 403 || x.status === 404)) inboxAllowed = false;
  inbox = x && x.status === 200 && Array.isArray(x.data) ? x.data : inboxAllowed ? inbox : null;
  const summaries: (Summary & { team?: boolean })[] = r.data.slice();
  if (team)
    summaries.push({
      team: true,
      id: team.id,
      listingId: '',
      travellerId: '',
      unread: team.unread,
      lastMessageAt: team.messages.at(-1)?.sentAt || '',
    });
  const conversations = summaries.sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1));
  if (team && (selected === 'team' || selected === team.id)) selected = team.id;
  const rows: Row[] = [];
  for (const c of conversations)
    rows.push({
      id: c.id,
      team: Boolean(c.team),
      unread: c.unread || 0,
      lastMessageAt: c.lastMessageAt,
      name: c.team ? '' : listingName(await listing(c.listingId)),
      other: c.team ? '' : otherSide(c),
    });
  set({ list: { kind: 'read', selected, inbox, rows, toTeam: !team } });
}

// ---- the team's inbox, for an administrator (ADR 153) ---------------------------------------------------------------
async function openInbox(id: string) {
  const key = INBOX + id;
  shownCount = 0;
  set(state => ({ openId: key, pane: { kind: 'loading' }, opened: state.opened + 1 }));
  const r = await S().call<InboxConversation>('/team-conversations/' + encodeURIComponent(id), { auth: auth() });
  if (r.status === 401) return signedOut();
  if (r.status === 404 || r.status === 403) return set({ pane: { kind: 'failed', text: words().notFound } });
  if (r.status !== 200 || !r.data) return set({ pane: { kind: 'failed', text: words().network } });
  drawInbox(r.data);
  markInboxRead(r.data);
  startPolling();
}
async function refreshInbox(key: string) {
  const r = await S().call<InboxConversation>('/team-conversations/' + encodeURIComponent(key.slice(INBOX.length)), {
    auth: auth(),
  });
  if (r.status !== 200 || !r.data || get().openId !== key) return;
  if (r.data.messages.length !== shownCount) {
    drawInbox(r.data);
    markInboxRead(r.data);
  }
}
function drawInbox(c: InboxConversation) {
  shownCount = c.messages.length;
  set(state => ({ pane: { kind: 'inbox', c }, drawn: state.drawn + 1 }));
}
/** Marking read is answered later; the list is read again once it is done, and a failure leaves it as it was. */
function markedRead(path: string) {
  S()
    .call<{ operationId: string }>(path, { method: 'POST', body: {}, auth: auth() })
    .then(r => (r.status === 202 && r.data ? S().settled(r.data.operationId, auth()) : null))
    .then(() => list(get().openId))
    .then(() => window.dispatchEvent(new CustomEvent('akoste:unread-changed')))
    .catch(() => null);
}
function markInboxRead(c: InboxConversation) {
  if (c.unread) markedRead('/team-conversations/' + encodeURIComponent(c.id) + '/read');
}

// ---- one conversation ---------------------------------------------------------------------------------------------
async function open(id: string) {
  shownCount = 0;
  set(state => ({ openId: id, pane: { kind: 'loading' }, opened: state.opened + 1 }));
  const r = await S().call<Conversation>('/conversations/' + encodeURIComponent(id), { auth: auth() });
  if (r.status === 401) return signedOut();
  if (r.status === 404 || r.status === 403) return set({ pane: { kind: 'failed', text: words().notFound } });
  if (r.status !== 200 || !r.data) return set({ pane: { kind: 'failed', text: words().network } });
  const c = r.data;
  const l = await listing(c.listingId);
  const me = get().me;
  const booking = c.bookingId
    ? me && me.id === c.travellerId
      ? '../bookings/#' + encodeURIComponent(c.bookingId)
      : '../host/'
    : null;
  shownCount = c.messages.length;
  set(state => ({ pane: { kind: 'conversation', c, title: listingName(l), other: otherSide(c), booking }, drawn: state.drawn + 1 })); // prettier-ignore
  markRead(c.id);
  startPolling();
}
async function refresh(id: string) {
  const r = await S().call<Conversation>('/conversations/' + encodeURIComponent(id), { auth: auth() });
  if (r.status !== 200 || !r.data || id !== get().openId) return;
  const pane = get().pane;
  if (r.data.messages.length !== shownCount && pane.kind === 'conversation') {
    shownCount = r.data.messages.length;
    set(state => ({ pane: { ...pane, c: r.data as Conversation }, drawn: state.drawn + 1 }));
    markRead(id);
  }
}
function markRead(id: string) {
  markedRead('/conversations/' + encodeURIComponent(id) + '/read');
}

// ---- the conversation with the Akoste team -------------------------------------------------------------------------
function openTeam() {
  shownCount = get().team?.messages.length ?? 0;
  set(state => ({ openId: 'team', pane: { kind: 'team' }, opened: state.opened + 1, drawn: state.drawn + 1 }));
  markTeamRead();
  startPolling();
}
async function refreshTeam() {
  const r = await S().call<TeamConversation>('/team-conversation', { auth: auth() });
  if (r.status !== 200 || !r.data || get().openId !== 'team') return;
  const team = r.data.id ? r.data : null;
  set({ team });
  if (team && team.messages.length !== shownCount) {
    shownCount = team.messages.length;
    set(state => ({ drawn: state.drawn + 1 }));
    markTeamRead();
  }
}
function markTeamRead() {
  const team = get().team;
  if (team && team.unread) markedRead('/team-conversations/' + encodeURIComponent(team.id) + '/read');
}

// ---- a first message, from a listing or a booking ------------------------------------------------------------------
async function compose(listingId: string, bookingId: string | null) {
  set(state => ({ openId: null, opened: state.opened + 1 }));
  const l = await listing(listingId);
  set({ pane: { kind: 'compose', title: listingName(l), listingId, bookingId } });
}

// ---- writing ------------------------------------------------------------------------------------------------------
/** Sends what the composer says to the conversation open: answered whether it was sent. */
export async function write(text: string, files: File[]): Promise<boolean> {
  const pane = get().pane;
  if (pane.kind === 'conversation') return send(pane.c.id, text, files);
  if (pane.kind === 'team') {
    const done = await command('/team-conversation/messages', { body: { text } });
    if (!done) return false;
    await list('team');
    await refreshTeam();
    return true;
  }
  if (pane.kind === 'inbox') {
    const done = await command('/team-messages', {
      body: { audience: { kind: 'accounts', accountIds: [pane.c.accountId] }, text },
    });
    if (!done) return false;
    const key = get().openId ?? '';
    await refreshInbox(key);
    await list(key);
    return true;
  }
  if (pane.kind === 'compose') {
    const done = await command('/conversations', {
      body: { listingId: pane.listingId, text, ...(pane.bookingId ? { bookingId: pane.bookingId } : {}) },
    });
    if (!done) return false;
    history.replaceState(
      null,
      '',
      location.pathname + S().keep + '#' + encodeURIComponent((done.result as { id: string }).id),
    );
    await route();
    return true;
  }
  return false;
}

async function send(id: string, text: string, files: File[]) {
  const attachmentIds: string[] = [];
  for (const file of files) {
    const up = await command(
      '/conversations/' + encodeURIComponent(id) + '/attachments?name=' + encodeURIComponent(file.name),
      { raw: await file.arrayBuffer() },
    );
    if (!up) return false;
    attachmentIds.push((up.result as { id: string }).id);
  }
  const done = await command('/conversations/' + encodeURIComponent(id) + '/messages', {
    body: attachmentIds.length ? { text, attachmentIds } : { text },
  });
  if (!done) return false;
  await refresh(id);
  await list(id);
  return true;
}

/** Reports a message of the other side, with its reason: answered whether it was. */
export async function report(messageId: string, why: string): Promise<boolean> {
  const done = await command('/messages/' + encodeURIComponent(messageId) + '/report', { body: { reason: why } });
  if (!done) return false;
  alert().show('ok', words().reported);
  return true;
}

/** Downloads a file joined to a message, with the account's token. */
export async function download(file: Attachment) {
  const T = words();
  try {
    const response = await fetch(S().api + '/attachments/' + encodeURIComponent(file.id), {
      headers: { authorization: 'Bearer ' + auth() },
    });
    if (!response.ok) return alert().show('error', T.fileGone);
    const url = URL.createObjectURL(await response.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name || 'file';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch {
    alert().show('error', T.network);
  }
}
