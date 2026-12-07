/* The /connect page: renders the assistants of connect-registry.js and the prompts it lists, in the page's language
   (connect-i18n.js), into the containers the HTML holds. It writes text nodes only, never HTML built from data.

   Analytics: the site has no analytics. The page announces what happened as a DOM event, `openstay:analytics`, whose
   detail is { name, integration?, prompt? } and nothing else, so that a privacy-respecting collector can be plugged in
   later without changing this file. No text a person typed or copied, no credential, no identifier of the person is
   ever in it, and an install click is only a click: nothing says the installation happened. */
(function () {
  'use strict';

  const R = window.OpenStayConnectRegistry;
  const I18N = window.OpenStayConnectI18n;
  if (!R || !I18N) return;
  const lang = /^fr/i.test(document.documentElement.lang || '') ? 'fr' : 'en';
  const T = I18N[lang];
  const config = R.configFrom(document);

  function track(name, detail) {
    const event = Object.assign({ name }, detail || {});
    try {
      window.dispatchEvent(new CustomEvent('openstay:analytics', { detail: event }));
    } catch {
      /* an old browser without CustomEvent: nothing is collected */
    }
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else node.setAttribute(k, v === true ? '' : String(v));
    });
    (children || []).forEach(c => {
      if (c !== null && c !== undefined) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  const announcer = document.getElementById('connect-announcer');
  function announce(message) {
    if (!announcer) return;
    announcer.textContent = '';
    // A new text node after a tick, so that a screen reader announces the same message twice in a row.
    setTimeout(() => (announcer.textContent = message), 30);
  }

  /** Writes text to the clipboard: the async API, then the legacy command; false when neither could. */
  async function writeClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* refused (permissions, an iframe): try the legacy way */
    }
    try {
      const area = el('textarea', { readonly: true, 'aria-hidden': 'true', class: 'offscreen' });
      area.value = text;
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  /** A copy button for `text`; on failure the text in `select` (if given) is selected for the person to copy. */
  function copyButton(text, label, onCopied, select) {
    const visible = el('span', { text: T.copy });
    const button = el('button', { type: 'button', class: 'btn copy', 'aria-label': label }, [visible]);
    let timer;
    button.addEventListener('click', async () => {
      const ok = await writeClipboard(text);
      clearTimeout(timer);
      if (ok) {
        visible.textContent = T.copied;
        button.dataset.state = 'copied';
        announce(T.copiedAnnounce);
        onCopied();
      } else {
        visible.textContent = T.copy;
        button.dataset.state = 'failed';
        announce(T.copyFailed);
        if (select) {
          const range = document.createRange();
          range.selectNodeContents(select);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }
      timer = setTimeout(() => {
        visible.textContent = T.copy;
        delete button.dataset.state;
      }, 2500);
    });
    return button;
  }

  function externalLink(href, label, attrs) {
    return el('a', Object.assign({ href, target: '_blank', rel: 'noopener noreferrer' }, attrs || {}), [
      label,
      el('span', { class: 'sr-only', text: ' ' + T.newTab }),
      el('span', { 'aria-hidden': 'true', class: 'ext', text: ' ↗' }),
    ]);
  }

  /** The MCP address, as a code block with its copy button. */
  function mcpField(integrationId) {
    const code = el('code', { class: 'mcp-url', text: config.mcpUrl });
    return el('div', { class: 'mcp-field' }, [
      code,
      copyButton(config.mcpUrl, T.copyLabel, () => track('mcp_url_copied', { integration: integrationId }), code),
    ]);
  }

  /** A step's words, with {mcp} as the address and {setup} as a link to the assistant's settings. */
  function stepContent(text, integration) {
    const li = el('li');
    text.split(/(\{mcp\}|\{setup\})/).forEach(part => {
      if (part === '{mcp}') li.appendChild(mcpField(integration.id));
      else if (part === '{setup}' && integration.setupUrl)
        li.appendChild(externalLink(integration.setupUrl, integration.setupUrl.replace(/^https:\/\//, '')));
      else if (part) li.appendChild(document.createTextNode(part));
    });
    return li;
  }

  /** The manual steps, behind a disclosure; `primary` styles its toggle as the card's main action. */
  function manualSteps(integration, words, primary) {
    const steps = el(
      'ol',
      { class: 'steps' },
      words.steps.map(s => stepContent(s, integration)),
    );
    const body = el('div', { class: 'steps-body' }, [steps]);
    if (words.requirements) body.appendChild(el('p', { class: 'requirements', text: words.requirements }));
    const summaryText = el('span', { text: primary ? T.showSteps : T.manualSetup });
    const summary = el('summary', { class: primary ? 'btn primary' : 'btn' }, [summaryText]);
    const details = el('details', { class: 'manual', 'data-manual': integration.id }, [summary, body]);
    details.addEventListener('toggle', () => {
      if (primary) summaryText.textContent = details.open ? T.hideSteps : T.showSteps;
      if (details.open) track('integration_manual_setup_opened', { integration: integration.id });
    });
    return details;
  }

  function card(integration) {
    const words = T.integrations[integration.id] || {};
    const name = words.name || integration.name;
    const titleId = 'int-' + integration.id;
    const status = integration.status;
    const head = el('div', { class: 'int-head' }, [
      el('span', { class: 'int-mark', 'aria-hidden': 'true', 'data-mark': integration.id }, [
        integration.generic ? '⌁' : integration.name.charAt(0),
      ]),
      el('h3', { id: titleId, text: name }),
      el('span', { class: 'status', 'data-status': status, text: T.status[status] }),
    ]);
    const body = [head, el('p', { class: 'int-desc', text: words.description || '' })];
    const actions = el('div', { class: 'int-actions' });

    if (status === 'unavailable') {
      body.push(el('p', { class: 'notice error', role: 'note', text: T.unavailable }));
    } else if (status === 'coming_soon') {
      body.push(el('p', { class: 'notice soon', text: words.comingSoonNote || '' }));
    } else if (integration.generic) {
      body.push(mcpField(integration.id));
      const facts = el('dl', { class: 'facts' }, [
        el('dt', { text: T.transport }),
        el('dd', { text: T.transportValue }),
        el('dt', { text: T.auth }),
        el('dd', { text: T.authValue }),
      ]);
      const discovery = R.protectedResourceUrl(config.mcpUrl);
      if (discovery) {
        facts.appendChild(el('dt', { text: T.discovery }));
        facts.appendChild(el('dd', {}, [el('code', { text: discovery })]));
      }
      body.push(facts);
      actions.appendChild(manualSteps(integration, words, false));
    } else if (status === 'available') {
      const install = externalLink(integration.installUrl, words.action, {
        class: 'btn primary',
        'data-action': 'install',
        'aria-describedby': words.actionNote ? titleId + '-note' : undefined,
      });
      install.addEventListener('click', () => track('integration_install_clicked', { integration: integration.id }));
      actions.appendChild(install);
      if (words.actionNote) body.push(el('p', { class: 'action-note', id: titleId + '-note', text: words.actionNote }));
      if (integration.manualSetupAvailable && words.steps) actions.appendChild(manualSteps(integration, words, false));
    } else if (status === 'manual_setup') {
      if (words.pendingNote) body.push(el('p', { class: 'action-note', text: words.pendingNote }));
      if (words.steps) actions.appendChild(manualSteps(integration, words, true));
    }

    if (actions.childNodes.length) body.push(actions);
    if (integration.documentationUrl) {
      const label = integration.generic ? T.docsGeneric : T.docs.replace('{vendor}', integration.vendor);
      body.push(el('p', { class: 'docs' }, [externalLink(integration.documentationUrl, label)]));
    }
    return el(
      'article',
      { class: 'int-card', 'data-integration': integration.id, 'data-status': status, 'aria-labelledby': titleId },
      body,
    );
  }

  function prompts(container) {
    const list = R.availablePrompts();
    ['traveller', 'host'].forEach(audience => {
      const mine = list.filter(p => p.audience === audience && T.prompts[p.id]);
      if (!mine.length) return;
      const headingId = 'prompts-' + audience;
      const items = mine.map(p => {
        const text = T.prompts[p.id];
        const quote = el('p', { class: 'prompt-text', text });
        const meta = p.signIn ? el('span', { class: 'tag', text: T.signIn }) : null;
        return el('li', { class: 'prompt', 'data-prompt': p.id }, [
          el('div', { class: 'prompt-body' }, [quote, meta]),
          copyButton(text, T.copyPromptLabel + text, () => track('example_prompt_copied', { prompt: p.id }), quote),
        ]);
      });
      container.appendChild(
        el('div', { class: 'prompt-group', role: 'group', 'aria-labelledby': headingId }, [
          el('h3', { id: headingId, text: T.audiences[audience] }),
          el('ul', { class: 'prompt-list' }, items),
        ]),
      );
    });
    container.appendChild(el('p', { class: 'sign-in-note', text: T.signInNote }));
  }

  const grid = document.getElementById('integrations');
  if (grid) {
    grid.textContent = '';
    R.resolveAll(config).forEach(i => grid.appendChild(card(i)));
  }
  const promptsBox = document.getElementById('prompt-groups');
  if (promptsBox) {
    promptsBox.textContent = '';
    prompts(promptsBox);
  }
  track('connect_page_viewed');
})();
