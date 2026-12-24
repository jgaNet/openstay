import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { fill, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHost, type Listing } from '@web/stores/host';
import { useState } from 'preact/hooks';

type Photo = { id: string; url: string };

/** One photo of the grid: the cover's badge, and its buttons, each at work on its own. */
function PhotoItem({
  photo,
  index,
  count,
  move,
  remove,
}: {
  photo: Photo;
  index: number;
  count: number;
  move(id: string, dir: number): Promise<void>;
  remove(id: string): Promise<void>;
}) {
  const P = words().photos;
  const [left, runLeft] = useBusy();
  const [right, runRight] = useBusy();
  const [removing, runRemove] = useBusy();
  return (
    <li class={index === 0 ? 'cover' : ''}>
      <img src={photo.url} alt="" loading="lazy" />
      {index === 0 && <span class="badge">{P.cover}</span>}
      <div class="photo-actions">
        {index > 0 && (
          <Button
            busy={left}
            data-move={photo.id}
            data-dir="-1"
            aria-label={P.left}
            onClick={() => runLeft(() => move(photo.id, -1))}
          >
            ←
          </Button>
        )}
        {index < count - 1 && (
          <Button
            busy={right}
            data-move={photo.id}
            data-dir="1"
            aria-label={P.right}
            onClick={() => runRight(() => move(photo.id, 1))}
          >
            →
          </Button>
        )}
        <Button
          busy={removing}
          data-remove={photo.id}
          aria-label={P.remove}
          onClick={() => runRemove(() => remove(photo.id))}
        >
          ✕
        </Button>
      </div>
    </li>
  );
}

/** A listing's photos: in order, the first is the cover; added from a file or from an address, moved, removed. */
export function ListingPhotos({ listing: l, auth }: { listing: Listing; auth: string }) {
  const T = words();
  const P = T.photos;
  const items = l.photos || [];
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const patch = useHost(state => state.patch);
  const [byUrl, runByUrl] = useBusy();
  const [byFile, runByFile] = useBusy();
  const [drawn, redraw] = useState(0);
  const path = '/listings/' + encodeURIComponent(l.id);

  // The photos read again; the card's summary follows, the cover being the first photo.
  const reload = async () => {
    const r = await S().call<Listing>(path, { auth });
    if (r.status !== 200 || !r.data) return;
    patch(l.id, { photos: r.data.photos || [] });
    redraw(n => n + 1);
  };

  const addUrl = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runByUrl(async () => {
      hide();
      const url = (form.elements.namedItem('url') as HTMLInputElement).value.trim();
      const made = await command(path + '/photos/from-url', { body: { url }, auth });
      if (!made) return;
      show('ok', P.added);
      void reload();
    });
  };

  // Several files, one after the other, in the order chosen: each its own command, each refusal kept with the file's name; the
  // photos that went in stay in, and the page says which did not and why.
  const addFiles = async (files: File[]) => {
    const refused: [string, string][] = [];
    let added = 0;
    for (const [i, file] of files.entries()) {
      if (files.length > 1) show('notice', fill(P.sending, { i: i + 1, n: files.length }));
      if (file.size > 10485760) {
        refused.push([file.name, T.errors?.InvalidPhotoSize ?? '']);
        continue;
      }
      const made = await command(path + '/photos?name=' + encodeURIComponent(file.name), {
        raw: await file.arrayBuffer(),
        auth,
        quiet: true,
      });
      if (!made) return;
      if (made.status === 'SUCCESS') added++;
      else refused.push([file.name, made.message ?? '']);
    }
    if (!refused.length) show('ok', added === 1 ? P.added : fill(P.addedMany, { n: added }));
    else
      show(
        'error',
        <>
          {fill(P.addedSome, { n: added })}
          <ul>
            {refused.map(([name, why], i) => (
              <li key={i}>
                <strong>{name}</strong> — {why}
              </li>
            ))}
          </ul>
        </>,
      );
    if (added) void reload();
  };

  const addFile = (event: Event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void runByFile(async () => {
      hide();
      const files = [...((form.elements.namedItem('file') as HTMLInputElement).files ?? [])];
      if (!files.length) return;
      const room = 20 - items.length;
      if (files.length > room) return show('error', fill(P.room, { n: Math.max(room, 0) }));
      return addFiles(files);
    });
  };

  const move = async (id: string, dir: number) => {
    hide();
    const ids = items.map(ph => ph.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const made = await command(path + '/photos/order', { method: 'PUT', body: { photoIds: ids }, auth });
    if (made) void reload();
  };

  const remove = async (id: string) => {
    hide();
    const made = await command(path + '/photos/' + encodeURIComponent(id) + '/remove', { body: {}, auth });
    if (made) {
      show('ok', P.removed);
      void reload();
    }
  };

  return (
    <div class="photos" key={drawn}>
      <h3>
        {P.title} <span class="muted small">{fill(P.count, { n: items.length })}</span>
      </h3>
      {items.length ? (
        <ul class="photo-grid">
          {items.map((ph, i) => (
            <PhotoItem key={ph.id} photo={ph} index={i} count={items.length} move={move} remove={remove} />
          ))}
        </ul>
      ) : (
        <p class="muted small">{P.none}</p>
      )}
      <p class="muted small">{P.hint}</p>
      <div class="photo-add">
        <form class="inline" data-add="url" onSubmit={addUrl}>
          <div class="field">
            <label>{P.fromUrl}</label>
            <input name="url" type="url" placeholder="https://…" required />
          </div>
          <Button class="pill-btn" type="submit" busy={byUrl}>
            {P.add}
          </Button>
        </form>
        <form class="inline" data-add="file" onSubmit={addFile}>
          <div class="field">
            <label>{P.fromFile}</label>
            <input name="file" type="file" accept="image/jpeg,image/png,image/webp" multiple required />
          </div>
          <Button class="pill-btn" type="submit" busy={byFile}>
            {P.add}
          </Button>
        </form>
      </div>
      <p class="muted small">{P.rule}</p>
    </div>
  );
}
