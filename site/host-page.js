// A host's page, the direct channel (the direct-channel storm): the homes a host, or an organisation, shows at one address of
// their own, /h/<name> (GitHub Pages answers it with 404.html, which brings the traveller here with the name after the hash). The
// page reads GET /host-pages/{name}, which anyone may, and shows what it answers: the listings the owner picked, in their
// order, or until they pick, every one they list; a listing unpublished since is not shown, nor one moved to another owner. Each
// card opens the listing's page saying the traveller came from the host's page, so the booking made there says so too. Homes
// only: a hotel's rooms are not on it.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const box = document.getElementById('page');
  const title = document.getElementById('title');
  const name = decodeURIComponent(location.hash.replace(/^#/, ''));
  const money = (c, cur) =>
    new Intl.NumberFormat(T.locale, { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: 0 }).format(
      (c || 0) / 100,
    );

  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  if (!S.api) return show('notice', T.prelaunch);
  if (!name) return show('error', T.noName);
  load();
  window.addEventListener('hashchange', () => location.reload());

  async function load() {
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    let r;
    try {
      r = await S.call('/host-pages/' + encodeURIComponent(name));
    } catch {
      return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    }
    if (r.status === 404) return void (box.innerHTML = `<p class="alert error">${T.notFound}</p>`);
    if (r.status !== 200) return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    const page = r.data;
    const heading = page.ownerName || page.name;
    title.textContent = heading;
    document.title = T.documentTitle.replace('{name}', heading);
    if (!page.listings.length) return void (box.innerHTML = `<p class="muted">${T.none}</p>`);
    box.innerHTML = `<h2>${T.homes}</h2><div class="cards"></div>`;
    const cards = box.querySelector('.cards');
    for (const l of page.listings) {
      const a = document.createElement('a');
      a.className = 'card';
      a.href = `${T.listingPath}${S.keep ? S.keep + '&' : '?'}source=hostPage#${encodeURIComponent(l.id)}`;
      const cover = l.coverPhoto
        ? `<img src="${esc(l.coverPhoto)}" alt="" loading="lazy" class="cover-photo" />`
        : `<span aria-hidden="true">🏠</span>`;
      const rating =
        l.rating && l.rating.count
          ? `<span class="rate">★ ${l.rating.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 })} <span class="muted">(${l.rating.count})</span></span>`
          : '';
      a.innerHTML = `<div class="cover">${cover}</div>
        <div class="row"><h3>${esc(l.title)}</h3>${rating}</div>
        <div class="sub">${esc(l.city)}</div>
        <div class="price tabular">${l.free ? `<b>${T.free}</b>` : `<b>${money(l.nightlyPrice, l.currency)}</b> <span class="muted">${T.aNight}</span>`}</div>`;
      cards.appendChild(a);
    }
  }
})();
