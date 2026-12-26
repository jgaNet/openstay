import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { KeptLink } from '@web/components/atoms/KeptLink';
import { Alert } from '@web/components/molecules/Alert';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { useSignedIn } from '@web/hooks/useSignedIn';
import { fill, lang, S, words, type Outcome } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

declare global {
  interface Window {
    /** web/static/terms-text.js: a terms version's Markdown drawn as elements, from text only. */
    renderTerms?: (container: HTMLElement, text: string, options: { prefix: string; contents: string }) => void;
  }
}

const COPY = {
  fr: {
    title: "Conditions d'utilisation",
    lede: "Publiez une version des conditions. La première s'applique dès sa publication ; chaque version suivante est annoncée à tous les comptes et s'applique au moins quinze jours plus tard (article 4.2). Une version publiée ne se modifie pas : une correction est une nouvelle version.",
    see: 'Voir la page des conditions →',
    online: 'En ligne',
    loading: 'Chargement…',
    publishTitle: 'Publier une version',
    version: 'Version',
    versionHint: 'Des lettres, des chiffres, des points ou des tirets : 2026.1, 2027.1…',
    effective: "Date d'effet",
    text: 'Texte (Markdown)',
    syntax: '# le titre, ## un article, ### une section, **gras**, des listes « - » et des tableaux « | ».',
    file: 'Charger un fichier .md',
    preview: 'Aperçu, tel que les comptes le liront',
    publish: 'Publier',
  },
  en: {
    title: 'Terms of use',
    lede: 'Publish a version of the terms. The first takes effect as soon as it is published; every later version is announced to every account and takes effect at least fifteen days later (article 4.2). A published version is never changed: a correction is a new version.',
    see: 'See the terms page →',
    online: 'Online',
    loading: 'Loading…',
    publishTitle: 'Publish a version',
    version: 'Version',
    versionHint: 'Letters, digits, dots or dashes: 2026.1, 2027.1…',
    effective: 'Takes effect on',
    text: 'Text (Markdown)',
    syntax: '# the title, ## an article, ### a section, **bold**, “-” lists and “|” tables.',
    file: 'Load a .md file',
    preview: 'Preview, as accounts will read it',
    publish: 'Publish',
  },
};

type Terms = { version: string; publishedAt: string; effectiveAt?: string; upcoming?: Terms | null };
type Current = { kind: 'loading' } | { kind: 'failed' } | { kind: 'none' } | { kind: 'read'; terms: Terms };

const DAY = 24 * 60 * 60 * 1000;
const day = (iso: string) => new Date(iso).toLocaleDateString(words().locale, { dateStyle: 'long' });
/** The passages still to fill in: text in square brackets that is not a link's. */
const blanks = (text: string) => [...new Set([...text.matchAll(/\[([^\]\n]{2,120})\](?!\()/g)].map(m => m[0]))];

/**
 * The administrators' page for the terms of use (the site's former admin-terms.js, request 98): the version in force and the next one
 * announced, and a form that publishes a new version — its number, the date it takes effect, its text in Markdown, typed or loaded
 * from a file, previewed as accounts will read it (terms-text.js, still loaded). The page asks before it publishes, and says which
 * passages are still to fill in; the rules are the domain's, its refusals shown by name.
 */
export default function AdminTermsPage() {
  const auth = useSignedIn();
  const copy = COPY[lang()];
  const T = words();
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [busy, run] = useBusy();
  const [current, setCurrent] = useState<Current>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const [text, setText] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const version = useRef<HTMLInputElement>(null);
  const effective = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const previewBox = useRef<HTMLDetailsElement>(null);
  const preview = useRef<HTMLDivElement>(null);

  // The preview, drawn by the site's own helper as accounts will read it.
  useEffect(() => {
    const box = preview.current;
    if (!box) return;
    box.replaceChildren();
    if (text.trim()) window.renderTerms?.(box, text, { prefix: 'preview-article', contents: T.contents });
    else box.textContent = T.emptyPreview;
  }, [text, T]);

  useEffect(() => {
    if (!auth) return;
    let gone = false;
    S()
      .call<Terms>('/terms')
      .then(r => {
        if (gone) return;
        if (r.status === 404) setCurrent({ kind: 'none' });
        else if (r.status !== 200 || !r.data) setCurrent({ kind: 'failed' });
        else setCurrent({ kind: 'read', terms: r.data });
      });
    return () => {
      gone = true;
    };
  }, [auth, round]);

  const inForce = current.kind === 'read' ? current.terms : null;
  // The earliest date a later version may take effect, from this device's day; the server decides on its own clock.
  const earliest = new Date(Date.now() + 15 * DAY).toISOString().slice(0, 10);
  const settled = current.kind === 'read' || current.kind === 'none';
  const hint = !settled
    ? ''
    : inForce
      ? fill(T.hintNext, { date: day(earliest), date30: day(new Date(Date.now() + 30 * DAY).toISOString()) })
      : T.hintFirst;
  const left = blanks(text);

  const loadFile = async (input: HTMLInputElement) => {
    const chosen = input.files && input.files[0];
    if (!chosen) return;
    const read = await chosen.text();
    body.current!.value = read;
    input.value = '';
    // A file named after its version (conditions-2026.1.fr.md) proposes that version.
    const named = /(\d{4}\.\d+)/.exec(chosen.name);
    if (named && !version.current!.value.trim()) version.current!.value = named[1];
    previewBox.current!.open = true;
    setText(read);
  };

  const publish = async () => {
    hide();
    const v = version.current!.value.trim();
    const typed = body.current!.value;
    if (blanks(typed).length && !confirm(T.confirmPlaceholders)) return;
    if (!confirm(fill(T.confirm, { version: v }))) return;
    let made: Outcome | null = null;
    await run(async () => {
      const at = effective.current!.value;
      made = await command('/admin/terms', {
        body: { version: v, text: typed, ...(at ? { effectiveAt: at } : {}) },
        auth,
      });
    });
    if (!made) return;
    show('ok', fill(T.published, { version: v }));
    form.current!.reset();
    setText('');
    setRound(n => n + 1);
  };

  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <p>
        <KeptLink class="link" href="../../terms/">
          {copy.see}
        </KeptLink>
      </p>
      <Alert />
      <section class="auth-card" aria-labelledby="current-title">
        <h2 id="current-title">{copy.online}</h2>
        <div id="current">
          {current.kind === 'loading' && <p class="muted">{copy.loading}</p>}
          {current.kind === 'failed' && <p class="alert error">{T.network}</p>}
          {current.kind === 'none' && <p>{T.none}</p>}
          {inForce && (
            <>
              <p>
                {fill(T.inForce, { version: inForce.version, date: day(inForce.effectiveAt || inForce.publishedAt) })}
              </p>
              <p class="muted">
                {inForce.upcoming
                  ? fill(T.upcoming, {
                      version: inForce.upcoming.version,
                      published: day(inForce.upcoming.publishedAt),
                      date: day(inForce.upcoming.effectiveAt!),
                    })
                  : T.noUpcoming}
              </p>
            </>
          )}
        </div>
      </section>
      <section class="auth-card" aria-labelledby="publish-title">
        <h2 id="publish-title">{copy.publishTitle}</h2>
        <form
          id="form-publish"
          noValidate
          ref={form}
          onSubmit={event => {
            event.preventDefault();
            if (auth) void publish();
          }}
        >
          <div class="field">
            <label for="terms-version">{copy.version}</label>
            <input
              id="terms-version"
              name="version"
              type="text"
              maxLength={20}
              placeholder="2026.1"
              autocomplete="off"
              required
              ref={version}
            />
            <p class="muted small">{copy.versionHint}</p>
          </div>
          <div class="field">
            <label for="terms-effective">{copy.effective}</label>
            <input
              id="terms-effective"
              name="effectiveAt"
              type="date"
              ref={effective}
              min={settled ? (inForce ? earliest : '') : undefined}
            />
            <p class="muted small" id="effective-hint">
              {hint}
            </p>
          </div>
          <div class="field">
            <label for="terms-body">{copy.text}</label>
            <textarea
              id="terms-body"
              name="text"
              rows={14}
              spellcheck
              required
              ref={body}
              onInput={event => setText(event.currentTarget.value)}
            />
            <p class="muted small">
              {copy.syntax}
              <br />
              <label class="link file-link">
                {copy.file}
                <input
                  id="terms-file"
                  type="file"
                  class="sr-only"
                  accept=".md,.markdown,.txt,text/markdown,text/plain"
                  onChange={event => void loadFile(event.currentTarget)}
                />
              </label>
            </p>
          </div>
          <div class="alert notice" id="placeholders" hidden={!left.length}>
            {left.length ? fill(T.placeholders, { list: left.join(', ') }) : ''}
          </div>
          <details class="terms-preview" id="preview-box" ref={previewBox}>
            <summary>{copy.preview}</summary>
            <div class="terms-text" id="preview" ref={preview} />
          </details>
          <Button class="pill-btn primary" id="publish" type="submit" busy={busy}>
            {copy.publish}
          </Button>
        </form>
      </section>
    </div>
  );
}
