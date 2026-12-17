// The account pages: sign-up, sign-in, my account. The client is api.js; the texts are the page's AKOSTE_UI.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const kind = document.body.dataset.page;
  const alertBox = document.getElementById('alert');
  const { show, hide, reason, command, busy } = S.page({
    T,
    alertBox,
    loginHref: kind === 'account' ? '../login/' : '',
  });
  // After signing in, back to the page that asked for it (a page of this site, read as the browser reads it: `/\evil`, a
  // tab in `//` or `javascript:` resolve elsewhere and are refused), or to the account.
  const next = S.params.get('next');
  const backTo = () => {
    if (!next || !next.startsWith('/')) return null;
    try {
      const url = new URL(next, location.origin);
      return url.origin === location.origin ? url.pathname + url.search + url.hash : null;
    } catch {
      return null;
    }
  };
  const toAccount = () => {
    location.href = backTo() || '../account/' + S.keep;
  };

  if (!S.api) {
    show('notice', T.prelaunch);
    document.querySelectorAll('button[type=submit], #ver-send, #terms-accept').forEach(b => (b.disabled = true));
    return;
  }
  document.querySelectorAll('.pw button').forEach(b =>
    b.addEventListener('click', () => {
      const input = b.parentElement.querySelector('input');
      const shown = input.type === 'text';
      input.type = shown ? 'password' : 'text';
      b.textContent = shown ? T.show : T.hide;
    }),
  );
  if (kind === 'account') return accountPage();
  if (kind === 'reset') return resetPage();
  return authPage();

  // ---- a forgotten password (ADR 128) ---------------------------------------------------------------------------
  // Without a link, the page asks for one by email; with the link the email carries (#account=…&token=…, in the fragment so
  // that it reaches no server's logs), it sets the new password.
  function resetPage() {
    const ask = document.getElementById('form-request');
    const set = document.getElementById('form-reset');
    // The link opened where this page already was (the same tab): only the fragment changed, so the page reads it again.
    window.addEventListener('hashchange', () => location.reload());
    const link = new URLSearchParams(location.hash.slice(1));
    const accountId = link.get('account');
    const token = link.get('token');
    if (accountId && token) {
      ask.hidden = true;
      set.hidden = false;
      document.getElementById('title').textContent = T.setTitle;
      document.getElementById('lede').textContent = T.setLede;
      set.elements.password.focus();
    }
    ask.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(document.getElementById('submit-request'), async () => {
        const email = ask.elements.email.value.trim();
        if (!email) return show('error', T.errors.InvalidEmailFormat);
        const made = await command('/accounts/password/reset-request', { body: { email } });
        if (made) {
          ask.hidden = true;
          show('ok', T.sent);
        }
      });
    });
    set.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(document.getElementById('submit-reset'), async () => {
        const password = set.elements.password.value;
        if (password !== set.elements.confirm.value) return show('error', T.mismatch);
        const made = await command('/accounts/password/reset', { body: { accountId, token, password } });
        if (made) {
          // Every session was signed out: the token this browser kept is no longer good.
          S.token.clear();
          history.replaceState(null, '', location.pathname + location.search);
          set.hidden = true;
          show('ok', T.changed);
        }
      });
    });
  }

  // ---- sign-up and sign-in -------------------------------------------------------------------------------------
  function authPage() {
    const form = document.getElementById('form');
    const submit = document.getElementById('submit');
    const signed = document.getElementById('signed');
    const existing = S.token.get();
    if (existing)
      S.call('/accounts/me', { auth: existing }).then(me => {
        if (me.status === 200) {
          form.hidden = true;
          signed.hidden = false;
          signed.querySelector('.who').textContent = me.data.email;
          signed.querySelector('.roles-line').textContent = T.rolesLine(me.data.roles || []);
        } else S.token.clear();
      });
    document.querySelectorAll('.switch a').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.search));
    const role = S.params.get('role');
    if (role) form.querySelectorAll('input[name=roles]').forEach(c => c.value === role && (c.checked = true));

    // Signing in takes two steps when the account has two-factor sign-in (request 77): the email and the password, then, on a
    // screen of its own, the code of the authenticator app (or a recovery code), sent with the email and the password kept from
    // the first step. Another account goes back to the first step.
    const codeStep = document.getElementById('twofactor');
    const credentials = document.getElementById('credentials');
    const title = document.getElementById('title');
    const lede = document.getElementById('lede');
    const backLine = document.getElementById('back-line');
    const links = [...document.querySelectorAll('.auth-card > .switch')];
    const first = { title: title.textContent, lede: lede?.textContent, submit: submit.textContent };
    let step = 'credentials';
    const showStep = next => {
      if (!codeStep || !credentials) return;
      step = next;
      const code = next === 'code';
      credentials.hidden = code;
      codeStep.hidden = !code;
      backLine.hidden = !code;
      links.forEach(p => (p.hidden = code));
      form.elements.code.required = code;
      title.textContent = code ? T.codeTitle : first.title;
      if (lede) lede.textContent = code ? T.codeLede.replace('{email}', form.elements.email.value.trim()) : first.lede;
      submit.textContent = code ? T.verify : first.submit;
      if (code) form.elements.code.focus();
      else {
        form.elements.code.value = '';
        form.elements.password.focus();
      }
    };
    document.getElementById('back')?.addEventListener('click', () => {
      hide();
      showStep('credentials');
    });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      hide();
      let next = step;
      await busy(submit, async () => {
        const email = form.elements.email.value.trim();
        const password = form.elements.password.value;
        if (kind === 'signup') {
          const roles = [...form.querySelectorAll('input[name=roles]:checked')].map(c => c.value);
          if (!roles.length) return show('error', T.errors.InvalidRoles);
          // Accepting the terms is declaring one's age (terms, article 3.1): the box is ticked, or nothing is sent.
          if (form.elements.adult && !form.elements.adult.checked) return show('error', T.errors.NotAdult);
          if (form.elements.confirm && form.elements.confirm.value !== password) return show('error', T.mismatch);
          const made = await command('/accounts', {
            body: { email, password, roles, language: document.documentElement.lang },
          });
          if (!made) return;
          const login = await S.call('/accounts/login', { method: 'POST', body: { email, password } });
          if (login.status === 200 && login.data && login.data.token) {
            S.token.set(login.data.token);
            show('ok', T.created);
            setTimeout(toAccount, 900);
          } else show('ok', T.createdSignIn);
          return;
        }
        const body = { email, password };
        const code = step === 'code' ? form.elements.code.value.trim().replace(/\s+/g, '') : '';
        if (step === 'code' && !code) {
          form.elements.code.focus();
          return show('error', T.needCode);
        }
        if (code) {
          if (/^[0-9]{6}$/.test(code)) body.code = code;
          else body.recoveryCode = code;
        }
        const login = await S.call('/accounts/login', { method: 'POST', body });
        if (login.status === 200 && login.data && login.data.token) {
          S.token.set(login.data.token);
          show('ok', T.welcome);
          setTimeout(toAccount, 600);
        } else if (login.status === 401 && login.data && login.data.twoFactorRequired) {
          // Asked for the code: the second step. Given a code that does not prove the sign-in: the same step, said so.
          if (step === 'code') {
            form.elements.code.value = '';
            show('error', T.wrongCode);
          }
          next = 'code';
        } else if (login.status === 401) {
          // Too many tries, or the password no longer holds: back to the first step.
          next = 'credentials';
          show('error', T.badCredentials);
        } else if (login.status === 400) show('error', T.badShape);
        else show('error', reason(login.data && login.data.error));
      });
      // After `busy`, which gives the button back its label: the step decides it.
      if (next !== step || next === 'code') showStep(next);
    });
  }

  // ---- my account ------------------------------------------------------------------------------------------------
  async function accountPage() {
    if (!S.token.get()) {
      location.href = '../login/' + S.keep;
      return;
    }
    const L = T.labels;
    const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
    let me;
    // Turning two-factor sign-in on or off, and changing the email, sign out every other session (ADR 155): the answer carries
    // this one's new token, kept from then on.
    let auth = S.token.get();
    const renewed = done => {
      const token = done && done.result && done.result.token;
      if (token) {
        S.token.set(token);
        auth = token;
      }
    };
    // Six digits are the authenticator app's code; anything else is a recovery code.
    const secondProof = value => {
      const v = String(value || '')
        .trim()
        .replace(/\s+/g, '');
      if (!v) return {};
      return /^[0-9]{6}$/.test(v) ? { code: v } : { recoveryCode: v };
    };
    // Each card of the page folds under its title (Identité open); a card is opened by the address's fragment (#terms,
    // #professional…), and by what is left to do in it.
    const unfold = (key, scroll = false) => {
      const card = document.querySelector(`details.fold[data-fold="${CSS.escape(key)}"]`);
      if (!card || card.closest('[hidden]')) return false;
      card.open = true;
      if (scroll) card.scrollIntoView({ block: 'start' });
      return true;
    };
    const unfoldFromAddress = () =>
      location.hash.length > 1 && unfold(decodeURIComponent(location.hash.slice(1)), true);
    window.addEventListener('hashchange', unfoldFromAddress);
    async function refresh() {
      const r = await S.call('/accounts/me', { auth });
      if (r.status !== 200) {
        S.token.clear();
        location.href = '../login/' + S.keep;
        return false;
      }
      me = r.data;
      document.getElementById('me-email').textContent = me.email;
      document.getElementById('me-roles').textContent = (me.roles || []).map(x => T.roleNames[x] || x).join(', ');
      document.documentElement.classList.toggle('is-host', (me.roles || []).includes('host'));
      const select = document.getElementById('language');
      if (me.language && [...select.options].some(o => o.value === me.language)) select.value = me.language;
      document.getElementById('ver-tag').hidden = !me.emailVerified;
      document.getElementById('ver-todo').hidden = !!me.emailVerified;
      document.getElementById('email-code-field').hidden = !me.twoFactor;
      return true;
    }
    async function terms() {
      const r = await S.call('/terms');
      const metaLine = document.getElementById('terms-meta');
      const text = document.getElementById('terms-text');
      const accept = document.getElementById('terms-accept');
      const tag = document.getElementById('terms-tag');
      const nextLine = document.getElementById('terms-next');
      const acceptNext = document.getElementById('terms-accept-next');
      if (r.status !== 200) return void (metaLine.textContent = L.termsNone);
      const current = r.data;
      const day = iso => new Date(iso).toLocaleDateString(T.locale, { dateStyle: 'long' });
      metaLine.textContent =
        fill(L.termsPub, { date: day(current.effectiveAt || current.publishedAt) }) + ' · ' + current.version;
      // The text read as it is written: its articles listed, its paragraphs and tables (terms-text.js).
      window.renderTerms(text, current.text, { prefix: 'account-article', contents: L.termsContents });
      text.hidden = false;
      // The next version, announced before it takes effect (terms, article 4.2): it may be accepted in advance, which stands for
      // the version in force until then.
      const next = current.upcoming;
      const nextDone = !!next && !!me && me.termsAccepted === next.version;
      const done = !!me && (me.termsAccepted === current.version || nextDone);
      tag.textContent = fill(L.termsDone, { version: nextDone ? next.version : current.version });
      tag.hidden = !done;
      // Accepting the terms is the declaration of being eighteen or older (terms, article 3.1): the button says both.
      const acceptVersion = version =>
        busy(version === current.version ? accept : acceptNext, async () => {
          hide();
          const made = await command('/accounts/me/terms/accept', { body: { version }, auth });
          if (!made) return;
          show('ok', T.termsAccepted);
          await refresh();
          await terms();
        });
      accept.hidden = done;
      // Terms still to accept are what is left to do: their card opens by itself.
      if (!done) unfold('terms');
      accept.textContent = fill(L.termsAccept, { version: current.version });
      accept.onclick = () => acceptVersion(current.version);
      nextLine.hidden = !next;
      acceptNext.hidden = !next || nextDone;
      if (next) {
        nextLine.textContent = fill(nextDone ? L.termsNextDone : L.termsNext, {
          version: next.version,
          date: day(next.effectiveAt),
        });
        acceptNext.textContent = fill(L.termsAccept, { version: next.version });
        acceptNext.onclick = () => acceptVersion(next.version);
      }
    }
    // A professional host's trader information (ADR 80), shown to travellers on the host's listings, with the consumer mediator the
    // host adheres to (terms, article 6.9): declared again to change it, removed for a host who no longer lets as a professional.
    async function trader() {
      if (!(me.roles || []).includes('host')) return;
      const form = document.getElementById('form-trader');
      const submit = document.getElementById('trader-submit');
      const clear = document.getElementById('trader-clear');
      const r = await S.call('/hosts/me/trader', { auth });
      const declared = r.status === 200 && r.data && r.data.legalName ? r.data : null;
      const F = form.elements;
      F.legalName.value = (declared && declared.legalName) || '';
      F.registrationNumber.value = (declared && declared.registrationNumber) || '';
      F.address.value = (declared && declared.address) || '';
      F.mediatorName.value = (declared && declared.mediator && declared.mediator.name) || '';
      F.mediatorWebsite.value = (declared && declared.mediator && declared.mediator.website) || '';
      document.getElementById('trader-tag').hidden = !declared;
      submit.textContent = declared ? L.traderUpdate : L.traderDeclare;
      clear.hidden = !declared;
      // `busy` gives the button back its label when the work ends: the form is read again after it, with its new label.
      form.onsubmit = async e => {
        e.preventDefault();
        hide();
        let made = null;
        await busy(submit, async () => {
          const mediatorName = F.mediatorName.value.trim();
          const mediatorWebsite = F.mediatorWebsite.value.trim();
          made = await command('/hosts/me/trader', {
            method: 'PUT',
            body: {
              legalName: F.legalName.value.trim(),
              registrationNumber: F.registrationNumber.value.trim(),
              address: F.address.value.trim(),
              mediator: mediatorName || mediatorWebsite ? { name: mediatorName, website: mediatorWebsite } : null,
            },
            auth,
          });
        });
        if (!made) return;
        show('ok', L.traderDeclared);
        await trader();
      };
      clear.onclick = async () => {
        hide();
        let made = null;
        await busy(clear, async () => {
          made = await command('/hosts/me/trader/clear', { auth });
        });
        if (!made) return;
        show('ok', L.traderCleared);
        await trader();
      };
    }
    // The assistants acting for the account (ADR 104): what each was allowed, and a way to take it back.
    async function agents() {
      const box = document.getElementById('agents');
      const r = await S.call('/accounts/me/agents', { auth });
      if (r.status !== 200) return void (box.innerHTML = `<p class="muted">${T.network}</p>`);
      if (!r.data.length) return void (box.innerHTML = `<p class="muted">${L.agentsNone}</p>`);
      const day = iso => (iso ? new Date(iso).toLocaleDateString(T.locale, { dateStyle: 'medium' }) : '—');
      box.innerHTML = '';
      for (const a of r.data) {
        const row = document.createElement('div');
        row.className = 'agent-row';
        const granted = a.status === 'granted';
        const scopes = a.scopes.map(x => L.scopeNames[x] || x).join(', ');
        row.innerHTML = `<div class="agent-what"><strong></strong><p class="muted small agent-id"></p><p class="muted small agent-when"></p><p class="small"></p></div>`;
        // An assistant known only by the address of its description (a URL as its client id) is named by its site; the
        // address stays below it, small.
        let site = null;
        try {
          site = /^https?:/.test(a.clientId) ? new URL(a.clientId).hostname : null;
        } catch {
          /* not an address */
        }
        row.querySelector('strong').textContent = a.clientName || site || a.clientId;
        const id = row.querySelector('.agent-id');
        if (!a.clientName && site) id.textContent = a.clientId;
        else id.remove();
        row.querySelector('.agent-when').textContent = granted
          ? fill(L.agentGranted, { granted: day(a.grantedAt), used: day(a.lastUsedAt) })
          : L.agentRevoked;
        row.querySelector('p.small:not(.muted)').textContent = scopes;
        if (granted) {
          const b = document.createElement('button');
          b.className = 'pill-btn';
          b.type = 'button';
          b.textContent = L.revoke;
          b.onclick = () =>
            busy(b, async () => {
              hide();
              if (await command(`/accounts/me/agents/${encodeURIComponent(a.id)}/revoke`, { body: {}, auth })) {
                show('ok', L.revoked);
                await agents();
              }
            });
          row.appendChild(b);
        }
        box.appendChild(row);
      }
    }
    if (!(await refresh())) return;
    // An email still to verify is what is left to do: its card opens by itself.
    if (!me.emailVerified) unfold('verification');
    unfoldFromAddress();
    await terms();
    await trader();
    await agents();
    twoFactor();

    // Two-factor sign-in (request 77): a secret for an authenticator app, shown as a QR code and in text, confirmed with a code
    // of six digits, which answers ten recovery codes to keep; turned off with a code or a recovery code. An administrator needs
    // it to act as an account (ADR 125).
    function twoFactor() {
      const F = T.tfa;
      const box = document.getElementById('tfa');
      document.getElementById('tfa-tag').hidden = !me.twoFactor;
      if (me.twoFactor) {
        box.innerHTML = `<p class="lede">${F.on}</p>
          <form id="tfa-off" class="inline" novalidate><div class="field"><label for="tfa-off-password">${F.password}</label><input id="tfa-off-password" name="password" type="password" autocomplete="current-password" required /></div><div class="field"><label for="tfa-off-code">${F.codeOrRecovery}</label><input id="tfa-off-code" name="code" type="text" autocomplete="one-time-code" required /></div><button class="pill-btn" type="submit">${F.turnOff}</button></form>`;
        document.getElementById('tfa-off').addEventListener('submit', e => {
          e.preventDefault();
          busy(e.target.querySelector('button'), async () => {
            hide();
            // The password and a code prove it is the person (ADR 155); every other session is signed out, this one renewed.
            const body = { password: e.target.elements.password.value, ...secondProof(e.target.elements.code.value) };
            const done = await command('/accounts/me/2fa/disable', { body, auth });
            if (!done) return;
            renewed(done);
            show('ok', F.turnedOff);
            await refresh();
            twoFactor();
          });
        });
        return;
      }
      box.innerHTML = `<p class="lede">${F.off}</p><button class="pill-btn primary" id="tfa-start" type="button">${F.turnOn}</button>`;
      document.getElementById('tfa-start').addEventListener('click', e =>
        busy(e.currentTarget, async () => {
          hide();
          const started = await command('/accounts/me/2fa', { body: undefined, auth });
          if (!started) return;
          const secret = started.result.secret;
          const uri =
            'otpauth://totp/' +
            encodeURIComponent('Akoste:' + me.email) +
            '?secret=' +
            secret +
            '&issuer=Akoste&algorithm=SHA1&digits=6&period=30';
          box.innerHTML = `<ol class="tfa-steps">
              <li>${F.step1}<div class="tfa-qr" id="tfa-qr" aria-label="${F.qr}"></div><p class="muted small">${F.manual} <code class="tfa-secret">${S.esc(secret.replace(/(.{4})/g, '$1 ').trim())}</code></p></li>
              <li>${F.step2}<form id="tfa-confirm" class="inline" novalidate><div class="field"><label for="tfa-code">${F.code}</label><input id="tfa-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required /></div><button class="pill-btn primary" type="submit">${F.confirm}</button></form></li>
            </ol>`;
          qr(document.getElementById('tfa-qr'), uri);
          document.getElementById('tfa-confirm').addEventListener('submit', e2 => {
            e2.preventDefault();
            busy(e2.target.querySelector('button'), async () => {
              hide();
              const code = e2.target.elements.code.value.trim();
              const confirmed = await command('/accounts/me/2fa/confirm', { body: { code }, auth });
              if (!confirmed) return;
              const codes = (confirmed.result && confirmed.result.recoveryCodes) || [];
              renewed(confirmed);
              await refresh();
              box.innerHTML = `<p class="alert ok">${F.turnedOn}</p>
                <p><b>${F.recovery}</b></p>
                <ul class="tfa-codes">${codes.map(c => `<li><code>${S.esc(c)}</code></li>`).join('')}</ul>
                <div class="actions"><button class="pill-btn" id="tfa-copy" type="button">${F.copy}</button><button class="pill-btn primary" id="tfa-done" type="button">${F.kept}</button></div>`;
              document.getElementById('tfa-tag').hidden = false;
              document.getElementById('tfa-copy').addEventListener('click', async () => {
                try {
                  await navigator.clipboard.writeText(codes.join('\n'));
                  show('ok', F.copied);
                } catch {
                  show('notice', F.copyByHand);
                }
              });
              document.getElementById('tfa-done').addEventListener('click', () => twoFactor());
            });
          });
        }),
      );
    }
    // The QR code of the secret, drawn by qrcodejs, loaded only when it is needed; the secret in text says the same.
    function qr(el, text) {
      const draw = () => {
        try {
          new window.QRCode(el, { text, width: 180, height: 180, correctLevel: window.QRCode.CorrectLevel.M });
        } catch {
          el.hidden = true;
        }
      };
      if (window.QRCode) return draw();
      const js = document.createElement('script');
      js.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
      js.onload = draw;
      js.onerror = () => (el.hidden = true);
      document.head.appendChild(js);
    }

    // The account's data as one JSON file (ADR 51), saved by the browser.
    document.getElementById('export').addEventListener('click', e =>
      busy(e.currentTarget, async () => {
        hide();
        const r = await S.call('/accounts/me/export', { auth });
        if (r.status !== 200) return show('error', reason(r.data && r.data.error));
        const url = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' }));
        const link = Object.assign(document.createElement('a'), { href: url, download: L.exportName });
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }),
    );

    // Closing the account (ADR 52): refused while a stay is to come; once closed, the token no longer signs in.
    document.getElementById('close').addEventListener('click', e => {
      if (!confirm(L.closeConfirm)) return;
      busy(e.currentTarget, async () => {
        hide();
        if (await command('/accounts/me/close', { body: {}, auth })) {
          S.token.clear();
          show('ok', L.closed);
          setTimeout(() => (location.href = '../' + S.keep), 2000);
        }
      });
    });
    document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));

    // Changing the email (ADR 155): the password, and with two-factor sign-in on a code, prove it is the person; the old address is
    // told, the new one is to be verified, and every other session is signed out.
    document.getElementById('form-email').addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(e.target.querySelector('button'), async () => {
        const f = e.target.elements;
        const body = {
          email: f.email.value.trim(),
          password: f.password.value,
          ...(me && me.twoFactor ? secondProof(f.code.value) : {}),
        };
        const made = await command('/accounts/me/email', { method: 'PUT', body, auth });
        if (!made) return;
        renewed(made);
        e.target.reset();
        show('ok', L.emailChanged);
        await refresh();
      });
    });
    // Every session of the account ends, this one included (ADR 155): back to the sign-in.
    document.getElementById('sessions-end').addEventListener('click', e => {
      if (!confirm(L.sessionsConfirm)) return;
      busy(e.currentTarget, async () => {
        hide();
        if (await command('/accounts/me/sessions/end', { body: {}, auth })) {
          S.token.clear();
          show('ok', L.sessionsEnded);
          setTimeout(() => (location.href = '../login/' + S.keep), 2000);
        }
      });
    });

    document.getElementById('form-language').addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(e.target.querySelector('button'), async () => {
        const language = document.getElementById('language').value;
        const made = await command('/accounts/me/language', { method: 'PUT', body: { language }, auth });
        if (made) {
          show('ok', T.saved);
          await refresh();
        }
      });
    });
    document.getElementById('ver-send').addEventListener('click', e => {
      hide();
      busy(e.currentTarget, async () => {
        const made = await command('/accounts/me/email/verify-request', { body: {}, auth });
        if (made) {
          show('ok', T.codeSent);
          document.getElementById('code').focus();
        }
      });
    });
    document.getElementById('form-verify').addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(e.target.querySelector('button'), async () => {
        const code = document.getElementById('code').value.trim();
        const made = await command('/accounts/me/email/verify', { body: { code }, auth });
        if (made) {
          show('ok', T.verified);
          await refresh();
        }
      });
    });
  }
})();
