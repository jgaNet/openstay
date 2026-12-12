// The assistant's pages (site/assistant/, site/en/assistant/): a button with data-copy puts its text on the clipboard and says
// so for a moment, in the words of the page; the page is whole without it.
(function () {
  'use strict';
  async function copy(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* the legacy command below */
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }

  const live = document.createElement('p');
  live.className = 'sr-only';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  document.body.appendChild(live);
  const copied = document.documentElement.lang === 'en' ? 'Copied: ' : 'Copié : ';

  document.addEventListener('click', async event => {
    const button = event.target instanceof Element ? event.target.closest('button[data-copy]') : null;
    if (!button) return;
    const text = button.getAttribute('data-copy');
    if (!(await copy(text))) return;
    live.textContent = copied + text;
    button.classList.add('ok');
    const done = button.getAttribute('data-done');
    const label = button.textContent;
    if (done) button.textContent = done;
    setTimeout(() => {
      button.classList.remove('ok');
      if (done) button.textContent = label;
    }, 1500);
  });
})();
