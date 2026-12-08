// Installing the app (ADR 129): the site is the app, installed from the browser, with no store. Every [data-install] control
// asks the browser to install it where the browser offers to (Chrome, Edge, Android: `beforeinstallprompt`), and otherwise opens
// a dialog with the steps for the device it is on (iPhone and iPad from Safari's Share menu, a Mac from Safari's File menu,
// Android and computers from the browser's menu). Once the site runs as the app, the controls are hidden.
(() => {
  const T = window.OPENSTAY_INSTALL_UI;
  const controls = () => document.querySelectorAll('[data-install]');
  if (!T) return;

  const standalone = () =>
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const hideAll = () => controls().forEach(c => (c.hidden = true));
  if (standalone()) return hideAll();

  let offer = null;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    offer = event;
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    hideAll();
  });

  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const mac = !ios && /Macintosh/.test(ua);
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\//.test(ua);
  const device = ios ? 'ios' : android ? 'android' : mac && safari ? 'mac' : 'computer';

  function dialog() {
    let box = document.getElementById('install-dialog');
    if (box) return box;
    box = document.createElement('dialog');
    box.id = 'install-dialog';
    box.className = 'install-dialog';
    box.setAttribute('aria-labelledby', 'install-title');
    const steps = key => `<ol>${T.steps[key].map(step => `<li>${step}</li>`).join('')}</ol>`;
    const others = Object.keys(T.steps)
      .filter(key => key !== device)
      .map(key => `<details><summary>${T.devices[key]}</summary>${steps(key)}</details>`)
      .join('');
    box.innerHTML = `
      <form method="dialog">
        <h2 id="install-title">${T.title}</h2>
        <p class="muted">${T.lede}</p>
        <h3>${T.devices[device]}</h3>
        ${steps(device)}
        <div class="install-others">${others}</div>
        <div class="install-close"><button class="pill-btn primary" value="close">${T.close}</button></div>
      </form>`;
    box.addEventListener('click', event => {
      if (event.target === box) box.close();
    });
    document.body.appendChild(box);
    return box;
  }

  async function install(event) {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('openstay:analytics', { detail: { name: 'app_install_clicked', device } }));
    if (offer) {
      const prompt = offer;
      offer = null;
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') hideAll();
      return;
    }
    const box = dialog();
    if (typeof box.showModal === 'function') box.showModal();
    else box.setAttribute('open', '');
    box.querySelector('button').focus();
  }

  const bind = () => controls().forEach(c => c.addEventListener('click', install));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
