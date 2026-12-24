import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { statusWord, useHost, type Listing } from '@web/stores/host';

/**
 * Whether the search shows the listing (the unlisted-listing storm): listed, or unlisted and still bookable by anyone with its
 * link; no approval (PUT /listings/{id}/visibility). The card's pills follow.
 */
export function VisibilityTool({ listing: l, auth }: { listing: Listing; auth: string }) {
  const V = words().visibility;
  const command = useCommand();
  const show = useAlert(state => state.show);
  const hide = useAlert(state => state.hide);
  const patch = useHost(state => state.patch);
  const [saving, run] = useBusy();
  const unlisted = l.visibility === 'unlisted';

  const change = () =>
    run(async () => {
      hide();
      const next = unlisted ? 'listed' : 'unlisted';
      const made = await command('/listings/' + encodeURIComponent(l.id) + '/visibility', {
        method: 'PUT',
        body: { visibility: next },
        auth,
      });
      if (!made) return;
      patch(l.id, { visibility: next });
      show('ok', next === 'unlisted' ? V.unlistedDone : V.listedDone);
    });

  return (
    <details>
      <summary>
        {V.title} <span class="muted small">{unlisted ? statusWord('unlisted') : V.listedShort}</span>
      </summary>
      <p class="muted small">{unlisted ? V.unlisted : V.listed}</p>
      <Button class="pill-btn" busy={saving} onClick={change}>
        {unlisted ? V.list : V.unlist}
      </Button>
    </details>
  );
}
