// The photos of a listing or a room type, full screen: a touch on a photo of the page's gallery opens them all at that one,
// a swipe left or right moves to the next or the previous (a scroll that snaps to each photo, the browser's own gesture),
// the arrows and the keyboard do the same on a computer, and the cross, Escape or the back gesture close them. The gallery's
// links still lead to each photo for a browser without script.
(() => {
  const en = (document.documentElement.lang || 'fr').startsWith('en');
  const T = en
    ? { label: 'Photos', close: 'Close', prev: 'Previous photo', next: 'Next photo' }
    : { label: 'Photos', close: 'Fermer', prev: 'Photo précédente', next: 'Photo suivante' };
  let box = null;
  let track = null;
  let count = null;
  let total = 0;
  let opener = null;

  // Which photo is on screen: the track's scroll, in widths of the screen.
  const current = () => (track ? Math.round(track.scrollLeft / Math.max(1, track.clientWidth)) : 0);
  const show = (i, smooth) => {
    const to = Math.max(0, Math.min(total - 1, i));
    track.scrollTo({ left: to * track.clientWidth, behavior: smooth ? 'smooth' : 'instant' });
  };
  const tell = () => {
    const i = current();
    count.textContent = `${i + 1} / ${total}`;
    box.querySelector('.lb-prev').disabled = i === 0;
    box.querySelector('.lb-next').disabled = i === total - 1;
  };

  function keys(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(current() + 1, true);
    else if (e.key === 'ArrowLeft') show(current() - 1, true);
  }

  function close(fromHistory) {
    if (!box) return;
    box.remove();
    box = track = count = null;
    document.documentElement.classList.remove('lb-open');
    document.removeEventListener('keydown', keys);
    if (!fromHistory && history.state && history.state.lightbox) history.back();
    if (opener) opener.focus();
  }

  function open(urls, start, alt, from) {
    if (box) close(true);
    opener = from;
    total = urls.length;
    box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', T.label);
    const esc = s =>
      String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    box.innerHTML = `<div class="lb-track">${urls
      .map(
        (u, i) =>
          `<figure class="lb-slide"><img src="${esc(u)}" alt="${i === 0 ? esc(alt) : ''}" ${Math.abs(i - start) > 1 ? 'loading="lazy"' : ''} /></figure>`,
      )
      .join('')}</div>
      <div class="lb-bar"><span class="lb-count" aria-live="polite"></span><button type="button" class="lb-close" aria-label="${T.close}">✕</button></div>
      <button type="button" class="lb-prev" aria-label="${T.prev}">‹</button>
      <button type="button" class="lb-next" aria-label="${T.next}">›</button>`;
    document.body.appendChild(box);
    document.documentElement.classList.add('lb-open');
    track = box.querySelector('.lb-track');
    count = box.querySelector('.lb-count');
    box.querySelector('.lb-close').addEventListener('click', () => close());
    box.querySelector('.lb-prev').addEventListener('click', () => show(current() - 1, true));
    box.querySelector('.lb-next').addEventListener('click', () => show(current() + 1, true));
    // A touch beside the photo closes, as on every phone's viewer; a touch on the photo does nothing.
    track.addEventListener('click', e => {
      if (e.target === track || e.target.classList.contains('lb-slide')) close();
    });
    let ticking = false;
    track.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (track) tell();
      });
    });
    document.addEventListener('keydown', keys);
    // The phone's back gesture closes the photos rather than leaving the page.
    history.pushState({ lightbox: true }, '');
    show(start, false);
    tell();
    box.querySelector('.lb-close').focus();
  }

  window.addEventListener('popstate', () => close(true));
  window.addEventListener('resize', () => {
    if (track) show(current(), false);
  });

  // Every link of a gallery opens the viewer on its photo, with the gallery's other photos beside it.
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('.gallery a');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
    const links = [...a.closest('.gallery').querySelectorAll('a')];
    e.preventDefault();
    const main = a.closest('.gallery').querySelector('.gallery-main img');
    open(
      links.map(l => l.getAttribute('href')),
      links.indexOf(a),
      main ? main.getAttribute('alt') || '' : '',
      a,
    );
  });
})();
