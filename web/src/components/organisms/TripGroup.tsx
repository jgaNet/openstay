import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { fill, words } from '@web/lib/akoste';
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

/** The group: its members (the organiser removes one), the invitation link to share, an invitation by email, and a new link. */
export function TripGroup({ trip, me }: { trip: Trip; me: string | null }) {
  const T = words();
  const owner = trip.ownerId === me;
  const invitation = new URL('join/#' + trip.invitation, location.href.split('#')[0]).href;
  const base = `/trips/${encodeURIComponent(trip.id)}`;
  const hide = () => useAlert.getState().hide();
  const [inviting, run] = useBusy();
  // Any member invites a companion by email (ADR 237): Akoste sends the link, with a temporary password to an address with no account.
  const invite = (e: Event) => {
    e.preventDefault();
    hide();
    const input = (e.currentTarget as HTMLFormElement).elements.namedItem('email') as HTMLInputElement;
    const email = input.value.trim();
    if (!email) return void input.focus();
    void run(async () => {
      const { command, auth } = useTrip.getState();
      if (await command!(base + '/invitation/send', { auth, body: { email } })) {
        input.value = '';
        useAlert.getState().show('ok', fill(T.invited, { email }));
      }
    });
  };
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
      <form class="field trip-invite" noValidate onSubmit={invite}>
        <label for="invite-email">{T.inviteByEmail}</label>{' '}
        <div class="trip-copy">
          <input type="email" id="invite-email" name="email" autocomplete="off" inputMode="email" required />
          <Button class="pill-btn" type="submit" busy={inviting} data-action="invite-send">
            {T.inviteSend}
          </Button>
        </div>{' '}
        <span class="hint">{T.inviteEmailHint}</span>
      </form>{' '}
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
