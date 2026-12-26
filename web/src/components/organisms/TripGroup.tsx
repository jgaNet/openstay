import { BusyButton } from '@web/components/atoms/BusyButton';
import { words } from '@web/lib/akoste';
import type { Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/** Copies the address in a field of the page, selected first: said copied, or to be copied by hand. */
export function copyField(id: string): void {
  const T = words();
  const { show, hide } = useAlert.getState();
  hide();
  const input = document.getElementById(id) as HTMLInputElement;
  input.select();
  void navigator.clipboard?.writeText(input.value).then(
    () => show('ok', T.copied),
    () => show('notice', T.copyByHand),
  );
}

/** The group: its members (the organiser removes one), the invitation link to share, and a new one. */
export function TripGroup({ trip, me }: { trip: Trip; me: string | null }) {
  const T = words();
  const owner = trip.ownerId === me;
  const invitation = new URL('join/#' + trip.invitation, location.href.split('#')[0]).href;
  const base = `/trips/${encodeURIComponent(trip.id)}`;
  const hide = () => useAlert.getState().hide();
  const send = async (path: string, message: string) => {
    const { command, auth, reread } = useTrip.getState();
    if (await command!(path, { auth })) await reread(message);
  };
  return (
    <section class="trip-section" id="group" aria-labelledby="group-title">
      <h2 id="group-title">{T.group}</h2>{' '}
      <ul class="trip-members">
        {trip.members.map(m => (
          <li key={m.accountId}>
            <span>
              {m.name || T.someone}
              {m.owner && (
                <>
                  {' '}
                  <span class="pill">{T.organiser}</span>
                </>
              )}
              {m.accountId === me && (
                <>
                  {' '}
                  <span class="muted">{T.you}</span>
                </>
              )}
            </span>{' '}
            {owner && !m.owner && (
              <BusyButton
                class="link-btn"
                data-action="remove-member"
                data-id={m.accountId}
                ask={() => (hide(), confirm(T.confirmRemoveMember))}
                work={() => send(`${base}/members/${encodeURIComponent(m.accountId)}/remove`, T.memberRemoved)}
              >
                {T.removeMember}
              </BusyButton>
            )}
          </li>
        ))}
      </ul>{' '}
      <div class="field">
        <label for="invitation">{T.invitation}</label>{' '}
        <div class="trip-copy">
          <input type="text" id="invitation" readOnly value={invitation} />
          <button
            type="button"
            class="pill-btn"
            data-action="copy"
            data-target="invitation"
            onClick={() => copyField('invitation')}
          >
            {T.copy}
          </button>
        </div>{' '}
        <span class="hint">{T.invitationHint}</span>
      </div>{' '}
      {owner && (
        <BusyButton
          class="link-btn"
          data-action="renew-invitation"
          ask={() => (hide(), confirm(T.confirmRenewInvitation))}
          work={() => send(base + '/invitation/renew', T.invitationRenewed)}
        >
          {T.renewInvitation}
        </BusyButton>
      )}
    </section>
  );
}
