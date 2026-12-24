import { useCallback, useEffect, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { fillIn, useAccount } from '@web/stores/account';

type Agent = {
  id: string;
  clientId: string;
  clientName?: string;
  status: string;
  scopes: string[];
  grantedAt?: string;
  lastUsedAt?: string;
};

const COPY = {
  fr: {
    title: 'Assistants connectés',
    lede: 'Les assistants IA (ChatGPT, Claude…) qui agissent pour votre compte, et ce que vous leur avez permis. Rien qui vous engage ne se fait sans votre accord sur Akoste.',
  },
  en: {
    title: 'Connected assistants',
    lede: 'The AI assistants (ChatGPT, Claude…) that act for your account, and what you allowed them. Nothing that engages you happens without your approval on Akoste.',
  },
};

/** One assistant: who it is, when it was allowed and last used, what it may do, and a way to take it back. */
function AgentRow({ agent: a, onRevoked }: { agent: Agent; onRevoked: () => Promise<void> }) {
  const T = words();
  const L = T.labels;
  const auth = useAccount(state => state.auth);
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const granted = a.status === 'granted';
  const day = (iso?: string) =>
    iso
      ? (S().figures as (iso: string, locale: string, o: object) => string)(iso, T.locale, { dateStyle: 'medium' })
      : '—';
  // An assistant known only by the address of its description (a URL as its client id) is named by its site; the address stays
  // below it, small.
  let site: string | null = null;
  try {
    site = /^https?:/.test(a.clientId) ? new URL(a.clientId).hostname : null;
  } catch {
    /* not an address */
  }
  const revoke = () =>
    run(async () => {
      hide();
      if (await command(`/accounts/me/agents/${encodeURIComponent(a.id)}/revoke`, { body: {}, auth })) {
        show('ok', L.revoked);
        await onRevoked();
      }
    });
  return (
    <div class="agent-row">
      <div class="agent-what">
        <strong>{a.clientName || site || a.clientId}</strong>
        {!a.clientName && site && <p class="muted small agent-id">{a.clientId}</p>}
        <p class="muted small agent-when">
          {granted ? fillIn(L.agentGranted, { granted: day(a.grantedAt), used: day(a.lastUsedAt) }) : L.agentRevoked}
        </p>
        <p class="small">{a.scopes.map(x => L.scopeNames[x] || x).join(', ')}</p>
      </div>
      {granted && (
        <Button class="pill-btn" type="button" busy={busy} onClick={revoke}>
          {L.revoke}
        </Button>
      )}
    </div>
  );
}

/** The assistants acting for the account (ADR 104): what each was allowed, and a way to take it back. */
export function AssistantsCard() {
  const T = words();
  const L = T.labels;
  const copy = COPY[lang()];
  const { me, auth } = useAccount();
  const [agents, setAgents] = useState<Agent[] | 'failed' | null>(null);
  const read = useCallback(async () => {
    const r = await S().call<Agent[]>('/accounts/me/agents', { auth });
    setAgents(r.status === 200 && r.data ? r.data : 'failed');
  }, [auth]);
  const ready = Boolean(me);
  useEffect(() => {
    if (ready) void read();
  }, [ready, read]);
  return (
    <FoldCard fold="assistants" titleId="agents-title" title={copy.title}>
      <p class="lede">{copy.lede}</p>
      <div id="agents">
        {agents === 'failed' && <p class="muted">{T.network}</p>}
        {Array.isArray(agents) && !agents.length && <p class="muted">{L.agentsNone}</p>}
        {Array.isArray(agents) && agents.map(a => <AgentRow key={a.id} agent={a} onRevoked={read} />)}
      </div>
    </FoldCard>
  );
}
