import { useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { Spinner } from '@web/components/atoms/Spinner';
import { Waiting } from '@web/components/molecules/Waiting';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { statusOf, when, type Approval } from '@web/lib/approval';
import { useAlert } from '@web/stores/alert';

type Assistant = { name: string; home: string };

/**
 * Once the person has decided here and the outcome is settled, the conversation goes on in the assistant: the page says so, offers
 * the way back to it, and closes itself where the browser lets a page close (a tab the assistant opened).
 */
function BackToAssistant({ approval: a }: { approval: Approval }) {
  const T = words();
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    let stop: ReturnType<typeof setTimeout> | undefined;
    const close = setTimeout(() => {
      window.close();
      // A browser that keeps the page open: nothing more is awaited here, the wheel stops.
      stop = setTimeout(() => setWaiting(false), 500);
    }, 2500);
    return () => {
      clearTimeout(close);
      if (stop) clearTimeout(stop);
    };
  }, []);
  if (!a.client) return null;
  const known = (S().assistantOf as (name?: string) => Assistant | null)(a.client.name);
  return known ? (
    <>
      <p class="muted back-to-assistant" role="status">
        {waiting && <Spinner />}
        {T.closing.replace('{client}', known.name)}
      </p>
      <div class="actions">
        <a class="pill-btn primary" id="back" data-leaves="" href={known.home}>
          {T.backTo.replace('{client}', known.name)}
        </a>
      </div>
    </>
  ) : (
    <p class="muted back-to-assistant" role="status">
      {waiting && <Spinner />}
      {T.closingAny}
    </p>
  );
}

/** A payment approved goes on at the provider's page, followed only at an https address (S.followable). */
function ToProvider({ approval: a, url }: { approval: Approval; url: string }) {
  const T = words();
  useEffect(() => {
    // Back from the provider's page, the bookings page sends the person back to the assistant that asked.
    if (a.client) (S().returnTo as { keep(id: string, name?: string): void }).keep(a.intentionId, a.client.name);
    const go = setTimeout(() => (location.href = url), 1500);
    return () => clearTimeout(go);
  }, [a, url]);
  return (
    <>
      <p class="alert ok" role="status">
        <Spinner />
        {T.toProvider}
      </p>
      <div class="actions">
        <a class="pill-btn primary" data-leaves="" href={url}>
          {T.payAtProvider}
        </a>
      </div>
    </>
  );
}

/** The outcome, in the person's words; a payment's is the provider's page, where the person pays. */
function Done({ approval: a, back }: { approval: Approval; back: boolean }) {
  const T = words();
  const r = a.result || {};
  if (a.operation === 'PayBooking' && (r.actionUrl || r.payUrl)) {
    const url = S().followable(r.actionUrl || r.payUrl);
    if (!url) return <p class="alert error">{T.network}</p>;
    return <ToProvider approval={a} url={url} />;
  }
  return (
    <>
      <p class="alert ok">{T.dones[a.operation] || T.doneGeneric}</p>
      {a.operation === 'BookStay' && r.id && (
        <div class="actions">
          <a class="pill-btn primary" href={`../bookings/${S().keep}#${encodeURIComponent(r.id)}`}>
            {T.seeBooking}
          </a>
        </div>
      )}
      {back && a.client ? <BackToAssistant approval={a} /> : <p class="muted">{T.backToAssistant}</p>}
    </>
  );
}

type View =
  | { kind: 'decide'; approval: Approval; justDecided: boolean }
  | { kind: 'running' }
  | { kind: 'stillRunning' }
  | { kind: 'refused'; approval: Approval };

/**
 * Where the approval stands, and what the person may do (`#decision`): approve or say no; follow the operation once approved; see
 * its outcome; try again after a rule refused it.
 */
export function ApprovalDecision({
  approval,
  auth,
  read,
}: {
  approval: Approval;
  auth: string;
  read: () => Promise<Approval | { network: true } | { missing: true } | null>;
}) {
  const T = words();
  const { hide } = useAlert();
  const command = useCommand();
  const [granting, runGrant] = useBusy();
  const [refusing, runRefuse] = useBusy();
  const [retrying, runRetry] = useBusy();
  const [view, setView] = useState<View>({ kind: 'decide', approval, justDecided: false });

  // Once approved, the operation runs at once (ADR 119): the page reads the approval until it is settled.
  const follow = async () => {
    setView({ kind: 'running' });
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, i < 5 ? 500 : 1500));
      const a = await read();
      if (!a || 'network' in a || 'missing' in a) continue;
      const status = statusOf(a);
      if (status !== 'granted' && status !== 'pending')
        return setView({ kind: 'decide', approval: a, justDecided: true });
    }
    setView({ kind: 'stillRunning' });
  };
  const send = (run: typeof runGrant, step: 'grant' | 'refuse' | 'retry', then: () => unknown) =>
    run(async () => {
      hide();
      const sent = await command('/accounts/me/approvals/' + encodeURIComponent(approval.id) + '/' + step, {
        body: undefined,
        auth,
      });
      if (!sent) return;
      then();
    });

  useEffect(() => {
    if (view.kind === 'decide' && statusOf(view.approval) === 'granted') void follow();
    // Following starts once, from the approval as it was read.
  }, []);

  if (view.kind === 'running') return <div id="decision">{<Waiting>{T.running}</Waiting>}</div>;
  if (view.kind === 'stillRunning')
    return (
      <div id="decision">
        <p class="alert notice" role="status">
          {T.stillRunning}
        </p>
      </div>
    );
  if (view.kind === 'refused')
    return (
      <div id="decision">
        <p class="alert notice">{T.refusedDone}</p>
        <BackToAssistant approval={view.approval} />
      </div>
    );

  const a = view.approval;
  const just = view.justDecided;
  const status = statusOf(a);
  const expired = status === 'expired' || (status === 'pending' && new Date(a.expiresAt) < new Date());
  let body;
  if (expired) body = <p class="alert error">{T.expired}</p>;
  else if (status === 'refused')
    body = (
      <>
        <p class="alert notice">{T.refusedDone}</p>
        {just && <BackToAssistant approval={a} />}
      </>
    );
  else if (status === 'executed') {
    // A payment goes on at the provider's page: they come back to the assistant after paying.
    body = <Done approval={a} back={just} />;
  } else if (status === 'granted') body = <Waiting>{T.running}</Waiting>;
  else if (status === 'failed') {
    const name = a.error && a.error.name;
    const reason = (
      <p class="alert error">
        {T.failed} {name ? T.errors?.[name] || name : ''}
      </p>
    );
    // What was approved changed, or the request lacks what the operation needs: only a new request can help.
    if ((T.final_refusals as string[]).includes(name ?? ''))
      body = (
        <>
          {reason}
          <p class="muted">{T.askAgain}</p>
          {just && <BackToAssistant approval={a} />}
        </>
      );
    else
      body = (
        <>
          {reason}
          <p class="muted">{T.failedHow}</p>
          <div class="actions">
            <Button
              class="pill-btn primary"
              id="retry"
              type="button"
              busy={retrying}
              onClick={() => send(runRetry, 'retry', follow)}
            >
              {T.retry}
            </Button>
          </div>
        </>
      );
  } else
    body = (
      <>
        <p class="muted">{T.validUntil.replace('{when}', when(a.expiresAt))}</p>
        <p>{T.explain}</p>
        <div class="actions">
          <Button
            class="pill-btn primary"
            id="grant"
            type="button"
            busy={granting}
            onClick={() => send(runGrant, 'grant', follow)}
          >
            {T.grant}
          </Button>
          <Button
            class="pill-btn"
            id="refuse"
            type="button"
            busy={refusing}
            onClick={() => send(runRefuse, 'refuse', () => setView({ kind: 'refused', approval: a }))}
          >
            {T.refuse}
          </Button>
        </div>
        <p class="muted small">{T.notGranting}</p>
      </>
    );
  return <div id="decision">{body}</div>;
}
