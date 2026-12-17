// The appeal of a moderation decision (ADR 154): the link in the notice that told the owner a content of theirs was taken away
// opens this page with ?report=<id>. The owner, signed in, says why they disagree (POST /reports/{id}/appeal, answered at once);
// another administrator than the one who decided reviews it, and the answer comes as a notification and an e-mail. A refusal is
// the name of the rule (not the owner, nothing to appeal, already appealed, the six months passed, a reason too long).
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const form = document.getElementById('appeal');
  const report = new URLSearchParams(location.search).get('report');

  if (!S.api) return ((form.hidden = true), show('notice', T.prelaunch));
  if (!report) return ((form.hidden = true), show('error', T.noReport));
  const auth = S.token.get();
  if (!auth) return void (location.href = '../login/' + S.keep);

  form.addEventListener('submit', e => {
    e.preventDefault();
    busy(form.querySelector('button'), async () => {
      hide();
      const reason = form.elements.reason.value.trim();
      const made = await command(`/reports/${encodeURIComponent(report)}/appeal`, { body: { reason }, auth });
      if (!made) return;
      form.hidden = true;
      show('ok', T.sent);
    });
  });
})();
