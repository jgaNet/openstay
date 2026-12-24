import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import type { Listing } from '@web/stores/host';

type Point = { latitude: number; longitude: number };

declare global {
  interface Window {
    AkosteMap?: {
      picker(
        el: HTMLElement,
        start: { latitude?: number; longitude?: number; query?: string },
        onPick: (point: Point, found?: { postalCode?: string }) => void,
      ): Promise<void>;
      [name: string]: unknown;
    };
  }
}

/**
 * Where the home is: placed by its host on the map (map.js's picker, drawn the first time the part is opened), with the postal
 * code of its address; travellers see an area until they book (PUT /listings/{id}/location).
 */
export function PlaceTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const P = words().place;
  const located = l.location;
  const postalId = `postal-${l.id}`;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const [saving, run] = useBusy();
  const [changed, setChanged] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const postal = useRef<HTMLInputElement>(null);
  const point = useRef<Point | null>(located ? { latitude: located.latitude, longitude: located.longitude } : null);
  const ready = useRef(false);

  useEffect(() => {
    if (postal.current) postal.current.value = (located && located.postalCode) || '';
    // The postal code is read once, from the listing the page loaded.
  }, []);

  const opened = (event: Event) => {
    const details = event.currentTarget as HTMLDetailsElement;
    if (!details.open || ready.current || !picker.current) return;
    ready.current = true;
    details.dataset.ready = '1';
    void window.AkosteMap?.picker(picker.current, { ...(located || {}), query: located ? '' : l.city }, (p, found) => {
      point.current = p;
      if (found && found.postalCode && postal.current) postal.current.value = found.postalCode;
      setChanged(true);
    });
  };

  const save = () =>
    run(async () => {
      hide();
      if (!point.current) return;
      const code = (postal.current?.value ?? '').trim();
      const made = await command('/listings/' + encodeURIComponent(l.id) + '/location', {
        method: 'PUT',
        body: { ...point.current, ...(code ? { postalCode: code } : {}) },
        auth,
      });
      if (made) show('ok', P.saved);
    });

  return (
    <details onToggle={opened}>
      <summary>
        {P.title} <span class="muted small">{located ? P.placed : P.notPlaced}</span>
      </summary>
      <div class="picker" ref={picker} />
      <div class="field postal-field">
        <label for={postalId}>{P.postalCode}</label>
        <input
          ref={postal}
          id={postalId}
          name="postalCode"
          type="text"
          autocomplete="postal-code"
          inputMode="text"
          maxLength={10}
          onInput={() => {
            if (point.current) setChanged(true);
          }}
        />
        <p class="muted small">{P.postalHint}</p>
      </div>
      <div class="actions">
        <Button class="pill-btn" busy={saving} disabled={!changed} onClick={save}>
          {P.save}
        </Button>
      </div>
      <p class="muted small">{P.note}</p>
    </details>
  );
}
