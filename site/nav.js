// The home page's menu: the links that say why Port Ouvert (the price, transparency, questions) are grouped under one button, so
// that the bar keeps to one line. The button opens and closes them (aria-expanded); Escape, a click elsewhere or a link
// followed closes them, and Escape gives the focus back to the button.
(() => {
  for (const button of document.querySelectorAll('.nav-more-btn')) {
    const menu = document.getElementById(button.getAttribute('aria-controls'));
    if (!menu) continue;
    const set = open => {
      button.setAttribute('aria-expanded', String(open));
      menu.hidden = !open;
    };
    button.addEventListener('click', () => set(menu.hidden));
    menu.addEventListener('click', event => {
      if (event.target.closest('a')) set(false);
    });
    document.addEventListener('click', event => {
      if (!menu.hidden && !button.parentElement.contains(event.target)) set(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || menu.hidden) return;
      set(false);
      button.focus();
    });
    button.parentElement.addEventListener('focusout', event => {
      if (!menu.hidden && !button.parentElement.contains(event.relatedTarget)) set(false);
    });
  }
})();
