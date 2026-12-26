import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { TitledAccountColumn } from '@web/components/templates/TitledAccountColumn';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: {
    title: 'Contester une décision',
    lede: "Un contenu à vous a été retiré après un signalement. Si vous n'êtes pas d'accord, dites pourquoi : un autre administrateur que celui qui a décidé examine votre contestation, et vous recevez sa réponse par notification et par e-mail.",
    reason: 'Pourquoi la décision vous semble erronée',
    note: "Jusqu'à 2 000 caractères. Vous pouvez contester une décision une fois, dans les six mois qui la suivent.",
    send: 'Envoyer ma contestation',
  },
  en: {
    title: 'Appeal a decision',
    lede: 'A content of yours was taken down after a report. If you disagree, say why: another administrator than the one who decided reviews your appeal, and you receive the answer as a notification and by e-mail.',
    reason: 'Why the decision seems wrong to you',
    note: 'Up to 2,000 characters. A decision can be appealed once, within the six months that follow it.',
    send: 'Send my appeal',
  },
};

/**
 * The appeal of a moderation decision (the site's former appeal.js, ADR 154), opened with ?report=<id> from the notice that told the owner a
 * content of theirs was taken away: the owner, signed in, says why they disagree (POST /reports/{id}/appeal, answered at once).
 */
export default function AppealPage() {
  const T = words();
  const copy = COPY[lang()];
  const { show, hide } = useAlert();
  const command = useCommand();
  const [busy, run] = useBusy();
  const [report] = useState(() => new URLSearchParams(location.search).get('report'));
  const [auth] = useState(() => S().token.get());
  const configured = Boolean(S().api);
  const [hidden, setHidden] = useState(!configured || !report);
  const reason = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!configured) return void show('notice', T.prelaunch);
    if (!report) return void show('error', T.noReport);
    if (!auth) location.href = '../login/' + S().keep;
  }, [configured, report, auth, show, T]);

  const submit = (e: Event) => {
    e.preventDefault();
    if (!configured || !report || !auth) return;
    void run(async () => {
      hide();
      const made = await command(`/reports/${encodeURIComponent(report)}/appeal`, {
        body: { reason: reason.current?.value.trim() },
        auth,
      });
      if (!made) return;
      setHidden(true);
      show('ok', T.sent);
    });
  };

  return (
    <TitledAccountColumn title={copy.title} lede={copy.lede}>
      <form id="appeal" class="auth-card report-form" hidden={hidden} onSubmit={submit}>
        <div class="field">
          <label for="reason">{copy.reason}</label>
          <textarea id="reason" name="reason" rows={6} maxLength={2000} required ref={reason} />
        </div>
        <p class="muted small">{copy.note}</p>
        <Button class="pill-btn primary" type="submit" busy={busy}>
          {copy.send}
        </Button>
      </form>
    </TitledAccountColumn>
  );
}
