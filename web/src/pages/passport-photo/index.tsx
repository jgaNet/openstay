import { useEffect, useState } from 'preact/hooks';

import { TitledAccountColumn } from '@web/components/templates/TitledAccountColumn';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: {
    title: 'Ma photo de passeport',
    lede: 'Choisissez votre photo depuis cet appareil : elle devient la photo de votre passeport, sans vous connecter.',
  },
  en: {
    title: 'My passport photo',
    lede: 'Choose your photo from this device: it becomes the photo of your passport, without signing in.',
  },
};

type Link = { status: string; expiresAt: string; hasPhoto?: boolean };
type State = { kind: 'none' } | { kind: 'loading' } | { kind: 'open'; link: Link } | { kind: 'done' };

/** Whoever holds the link is not signed in: a token gone sends nowhere. */
const stay = () => undefined;

/**
 * The page a passport photo's upload link opens (the site's former passport-photo-upload.js): whoever holds the link sets the photo of one
 * passport from their device, without signing in, once. The secret is in the fragment (#…), so it reaches this page and never a
 * server's log; the page reads the link, sends the file chosen as one command, and says whether it went in, and why not.
 */
export default function PassportPhotoPage() {
  const T = words();
  const copy = COPY[lang()];
  const show = useAlert(state => state.show);
  const command = useCommand(stay);
  const [secret] = useState(() => decodeURIComponent(location.hash.replace(/^#/, '')));
  const path = '/passport-photo-upload-links/' + encodeURIComponent(secret);
  const [state, setState] = useState<State>({ kind: 'none' });

  useEffect(() => {
    if (!S().api) return void show('notice', T.prelaunch);
    if (!/^[A-Za-z0-9]{32,}$/.test(secret)) return void show('error', T.errors?.PassportPhotoUploadLinkNotFound);
    setState({ kind: 'loading' });
    void (async () => {
      const r = await S().call<Link>(path);
      if (r.status === 404)
        return void (setState({ kind: 'none' }), show('error', T.errors?.PassportPhotoUploadLinkNotFound));
      if (r.status !== 200 || !r.data) return void (setState({ kind: 'none' }), show('error', T.network));
      const link = r.data;
      if (link.status !== 'open') {
        setState({ kind: 'none' });
        return void show(
          'error',
          link.status === 'expired'
            ? T.errors?.PassportPhotoUploadLinkExpired
            : T.errors?.PassportPhotoUploadLinkClosed,
        );
      }
      setState({ kind: 'open', link });
    })();
  }, [secret, path, show, T]);

  const send = async (file: File) => {
    if (file.size > 5242880) return show('error', T.errors?.PassportPhotoRefused);
    show('notice', T.sending);
    const made = await command(path + '/photo', { method: 'PUT', raw: await file.arrayBuffer(), quiet: true });
    if (!made) return;
    if (made.status !== 'SUCCESS') return show('error', made.message);
    setState({ kind: 'done' });
    show('ok', T.done);
  };

  return (
    <TitledAccountColumn title={copy.title} lede={copy.lede}>
      <div id="upload">
        {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {state.kind === 'open' && (
          <>
            <p class="muted small">{T.until.replace('{when}', S().when(state.link.expiresAt, T.locale))}</p>
            {state.link.hasPhoto && <p class="muted small">{T.replaces}</p>}
            <label class="pill-btn primary" for="file">
              {T.choose}
            </label>
            <input
              id="file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={e => {
                const input = e.currentTarget as HTMLInputElement;
                if (input.files?.[0]) void send(input.files[0]);
              }}
            />
            <p class="muted small">{T.hint}</p>
          </>
        )}
        {state.kind === 'done' && (
          <p>
            <a class="pill-btn" href="../passport/">
              {T.see}
            </a>
          </p>
        )}
      </div>
    </TitledAccountColumn>
  );
}
