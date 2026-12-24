import { useCallback, useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { MarkupText } from '@web/components/atoms/MarkupText';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { statusWord, type Listing, type Unit } from '@web/stores/host';

type HostPage = {
  id: string;
  name: string;
  owner: { kind: 'account' | 'organisation'; id?: string };
  picked: boolean;
  listingIds: string[];
  shownListingIds: string[];
};
type Organisation = { id: string; name: string };

/** The address of a host's page, /h/<name>, from this page. */
const pageLink = (name: string): string =>
  new URL(words().hostPage.path + encodeURIComponent(name), location.href).href;

/** One host's page: its address, its name, and the homes it shows, picked in order. */
function HostPageBox({
  start,
  ownerName,
  homes,
  auth,
}: {
  start: HostPage;
  ownerName: string;
  homes: Listing[];
  auth: string;
}) {
  const H = words().hostPage;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [page, setPage] = useState(start);
  const [drawn, redraw] = useState(0);
  const [copied, setCopied] = useState(false);
  const [renaming, runRename] = useBusy();
  const [picking, runPick] = useBusy();
  const path = '/host-pages/' + encodeURIComponent(page.id);

  const ids = page.picked ? page.listingIds : page.shownListingIds;
  const shown = new Set(ids);
  const order = [...ids, ...homes.map(l => l.id).filter(id => !shown.has(id))];
  const byId = new Map(homes.map(l => [l.id, l]));
  const rows = order.filter(id => byId.has(id));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pageLink(page.name));
      setCopied(true);
    } catch {
      /* the link is shown; it can be copied by hand */
    }
  };
  const rename = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runRename(async () => {
      hide();
      const name = (form.elements.namedItem('name') as HTMLInputElement).value.trim();
      const made = await command(path + '/name', { method: 'PUT', body: { name }, auth });
      if (!made) return;
      setPage(before => ({ ...before, name }));
      setCopied(false);
      redraw(n => n + 1);
      show('ok', H.renamed);
    });
  };
  const pick = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runPick(async () => {
      hide();
      const listingIds = [...form.querySelectorAll<HTMLInputElement>('input[name=pick]:checked')].map(x => x.value);
      const made = await command(path + '/listings', { method: 'PUT', body: { listingIds }, auth });
      if (!made) return;
      setPage(before => ({ ...before, picked: true, listingIds }));
      setCopied(false);
      redraw(n => n + 1);
      show('ok', H.pickedDone);
    });
  };

  return (
    <div class="host-page">
      <h3>{ownerName}</h3>
      <p>
        <a href={pageLink(page.name)} target="_blank" rel="noopener" class="page-link">
          {pageLink(page.name)}
        </a>{' '}
        <button type="button" class="linkbtn" data-copy="" onClick={copy}>
          {copied ? H.copied : H.copy}
        </button>
      </p>
      <form class="inline rename" key={`rename-${drawn}`} onSubmit={rename}>
        <div class="field">
          <label for={`hp-name-${page.id}`}>{H.name}</label>
          <input id={`hp-name-${page.id}`} name="name" type="text" defaultValue={page.name} required />
        </div>
        <Button class="pill-btn" type="submit" busy={renaming}>
          {H.rename}
        </Button>
      </form>
      <form class="pick" key={`pick-${drawn}`} onSubmit={pick}>
        <p class="muted small">{page.picked ? H.picked : H.notPicked}</p>
        <ul class="trust-list">
          {rows.length ? (
            rows.map(id => {
              const l = byId.get(id) as Listing;
              return (
                <li key={id}>
                  <label>
                    <input type="checkbox" name="pick" value={id} defaultChecked={shown.has(id)} /> {l.title}{' '}
                    <span class="muted small">{statusWord(l.status)}</span>
                  </label>
                </li>
              );
            })
          ) : (
            <li class="muted">{H.noHomes}</li>
          )}
        </ul>
        <Button class="pill-btn primary" type="submit" busy={picking}>
          {H.pick}
        </Button>
      </form>
    </div>
  );
}

/**
 * The host's page, the direct channel (the direct-channel storm): one address of their own, /h/<name>, for their homes and for
 * each organisation they own or manage; opened, renamed, and the listings it shows picked, in order (GET /host-pages/mine,
 * POST /host-pages, PUT /host-pages/{id}/name, PUT /host-pages/{id}/listings). Homes only: a hotel's rooms are not offered.
 */
export function HostPagesTool({
  listings,
  units,
  auth,
}: {
  listings: Listing[];
  units: Map<string, Unit>;
  auth: string;
}) {
  const H = words().hostPage;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [opening, run] = useBusy();
  const [read, setRead] = useState<{ pages: HostPage[]; organisations: Organisation[]; at: number } | null>(null);

  const load = useCallback(async () => {
    const [p, o] = await Promise.all([
      S().call<HostPage[]>('/host-pages/mine', { auth }),
      S().call<Organisation[]>('/organisations/mine', { auth }),
    ]);
    if (p.status !== 200 || !Array.isArray(p.data)) return setRead(null);
    setRead(before => ({
      pages: p.data as HostPage[],
      organisations: o.status === 200 && Array.isArray(o.data) ? o.data : [],
      at: (before?.at ?? 0) + 1,
    }));
  }, [auth]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!read) return null;

  const { pages, organisations } = read;
  const homes = listings.filter(l => !units.has(l.id) && l.status !== 'archived');
  const ownersListings = (page: HostPage) =>
    homes.filter(l => (page.owner.kind === 'organisation' ? l.organisationId === page.owner.id : !l.organisationId));
  const ownerName = (page: HostPage) =>
    page.owner.kind === 'organisation'
      ? (organisations.find(x => x.id === page.owner.id) || { name: H.organisation }).name
      : H.mine;
  const withoutPage = [
    ...(pages.some(x => x.owner.kind === 'account') ? [] : [{ value: '', label: H.mine }]),
    ...organisations
      .filter(x => !pages.some(page => page.owner.kind === 'organisation' && page.owner.id === x.id))
      .map(x => ({ value: x.id, label: x.name })),
  ];

  const open = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void run(async () => {
      hide();
      const body: { name: string; organisationId?: string } = {
        name: (form.elements.namedItem('name') as HTMLInputElement).value.trim(),
      };
      const select = form.elements.namedItem('owner') as HTMLSelectElement | null;
      const owner = select ? select.value : withoutPage[0].value;
      if (owner) body.organisationId = owner;
      const made = await command('/host-pages', { body, auth });
      if (!made) return;
      show('ok', <MarkupText text={H.opened.split('{link}').join(S().esc(pageLink(body.name)))} />);
      await load();
    });
  };

  return (
    <section class="auth-card" key={read.at}>
      <h2>{H.title}</h2>
      <p class="muted small">{H.explain}</p>
      <div class="pages">
        {pages.map(page => (
          <HostPageBox
            key={page.id}
            start={page}
            ownerName={ownerName(page)}
            homes={ownersListings(page)}
            auth={auth}
          />
        ))}
      </div>
      <div class="open">
        {withoutPage.length > 0 && (
          <>
            <form class="inline" onSubmit={open}>
              <div class="field">
                <label for="hp-open-name">{H.name}</label>
                <input id="hp-open-name" name="name" type="text" required />
              </div>
              {(withoutPage.length > 1 || withoutPage[0].value) && (
                <div class="field">
                  <label for="hp-open-owner">{H.owner}</label>
                  <select id="hp-open-owner" name="owner">
                    {withoutPage.map(x => (
                      <option value={x.value} key={x.value}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <Button class="pill-btn primary" type="submit" busy={opening}>
                {H.open}
              </Button>
            </form>
            <p class="muted small">{H.nameRule}</p>
          </>
        )}
      </div>
    </section>
  );
}
