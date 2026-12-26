import { useCallback, useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { reason } from '@web/hooks/useCommand';
import { fill, lang, S, words, type Outcome } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: {
    title: 'Ajouter des photos',
    lede: "Choisissez les photos de votre logement depuis cet appareil : elles s'ajoutent à l'annonce, sans vous connecter.",
  },
  en: {
    title: 'Add photos',
    lede: 'Choose the photos of your home from this device: they are added to the listing, without signing in.',
  },
};

type Link = { title: string; status: string; photos: number; maxPhotos: number; expiresAt: string };
type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'open'; link: Link };

/**
 * A photo sent as its own command, its refusal answered rather than shown (api.js's `command` with `quiet`): the page is used
 * without signing in, so a token gone signs nobody out of anywhere.
 */
async function sendQuiet(path: string, raw: ArrayBuffer): Promise<Outcome | null> {
  const T = words();
  const accepted = await S().call<{ operationId?: string; error?: string }>(path, { method: 'POST', raw });
  if (accepted.status === 401) {
    S().token.clear();
    return null;
  }
  if (accepted.status === 200 || accepted.status === 201) return { status: 'SUCCESS', result: accepted.data };
  if (accepted.status !== 202) {
    const error = accepted.data?.error;
    return { status: 'ERROR', error, message: accepted.status === 400 ? T.badShape : reason(error) };
  }
  const outcome = await S().settled(String(accepted.data?.operationId));
  if (outcome.status === 'PENDING') return { status: 'PENDING', message: T.stillPending };
  if (outcome.status !== 'SUCCESS') return { status: 'ERROR', error: outcome.error, message: reason(outcome.error) };
  return outcome;
}

/**
 * The upload page an upload link opens (the site's former photo-upload.js, ADR 130): whoever holds the link adds photos to one listing from
 * their device, without signing in. The secret is in the fragment (#…), so it reaches this page and never a server's log; the
 * page reads the link (GET /photo-upload-links/{secret}), then sends each file chosen as its own command
 * (POST /photo-upload-links/{secret}/photos), and says which went in and which did not, and why.
 */
export default function PhotosPage() {
  const T = words();
  const copy = COPY[lang()];
  const show = useAlert(state => state.show);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const secret = decodeURIComponent(location.hash.replace(/^#/, ''));
  const valid = /^[A-Za-z0-9]{32,}$/.test(secret);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const r = await S().call<Link>('/photo-upload-links/' + encodeURIComponent(secret));
    if (r.status === 404) return (setState({ kind: 'idle' }), show('error', T.errors?.PhotoUploadLinkNotFound));
    if (r.status !== 200 || !r.data) return (setState({ kind: 'idle' }), show('error', T.network));
    const link = r.data;
    if (link.status !== 'open') {
      setState({ kind: 'idle' });
      return show(
        'error',
        link.status === 'expired' ? T.errors?.PhotoUploadLinkExpired : T.errors?.PhotoUploadLinkClosed,
      );
    }
    setState({ kind: 'open', link });
  }, [secret, show, T]);

  useEffect(() => {
    if (!S().api) return show('notice', T.prelaunch);
    if (!valid) return show('error', T.errors?.PhotoUploadLinkNotFound);
    void load();
  }, [valid, load, show, T]);

  // Several files, one after the other, in the order chosen: each its own command, each refusal kept with the file's name; the
  // photos that went in stay in.
  const send = async (files: File[]) => {
    const refused: [string, string][] = [];
    let added = 0;
    for (const [i, file] of files.entries()) {
      show('notice', fill(T.sending, { i: i + 1, n: files.length }));
      if (file.size > 10485760) {
        refused.push([file.name, T.errors?.InvalidPhotoSize ?? '']);
        continue;
      }
      const made = await sendQuiet(
        '/photo-upload-links/' + encodeURIComponent(secret) + '/photos?name=' + encodeURIComponent(file.name),
        await file.arrayBuffer(),
      );
      if (!made) return;
      if (made.status === 'SUCCESS') added++;
      else refused.push([file.name, made.message ?? '']);
    }
    await load();
    if (!refused.length) show('ok', added === 1 ? T.added : fill(T.addedMany, { n: added }));
    else
      show(
        'error',
        <>
          {fill(T.addedSome, { n: added })}
          <ul>
            {refused.map(([name, why], i) => (
              <li key={i}>
                <strong>{name}</strong> — {why}
              </li>
            ))}
          </ul>
        </>,
      );
  };

  const link = state.kind === 'open' ? state.link : null;
  const left = link ? Math.max(0, link.maxPhotos - link.photos) : 0;
  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <Alert />
      <div id="upload">
        {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {link && (
          <>
            <h2>{link.title}</h2>
            <p class="muted">{fill(T.count, { n: link.photos, left })}</p>
            <p class="muted small">{fill(T.until, { when: S().when(link.expiresAt, T.locale) })}</p>
            {left ? (
              <>
                <label class="pill-btn" for="files">
                  {T.choose}
                </label>
                <input
                  id="files"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  hidden
                  onChange={event => void send([...((event.currentTarget as HTMLInputElement).files ?? [])])}
                />
                <p class="muted small">{T.hint}</p>
              </>
            ) : (
              <p class="alert notice">{T.full}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
