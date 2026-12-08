// The upload page an upload link opens (ADR 129): whoever holds the link adds photos to one listing from their device, without
// signing in. The secret is in the fragment (#…), so it reaches this page and never a server's log; the page reads the link
// (GET /photo-upload-links/{secret}: the listing's title, how many photos it has and may still take, until when), then sends each
// file chosen as its own command (POST /photo-upload-links/{secret}/photos), and says which went in and which did not, and why.
// The page decides nothing: an expired, closed or replaced link is the API's word, in the page's.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, command } = S.page({ T, alertBox, loginHref: '../login/', onSignedOut: () => undefined });
  const esc = S.esc;
  const box = document.getElementById('upload');
  const secret = decodeURIComponent(location.hash.replace(/^#/, ''));

  if (!S.api) return show('notice', T.prelaunch);
  if (!/^[A-Za-z0-9]{32,}$/.test(secret)) return show('error', T.errors.PhotoUploadLinkNotFound);
  load();

  async function load() {
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/photo-upload-links/' + encodeURIComponent(secret));
    if (r.status === 404) return void ((box.innerHTML = ''), show('error', T.errors.PhotoUploadLinkNotFound));
    if (r.status !== 200) return void ((box.innerHTML = ''), show('error', T.network));
    const link = r.data;
    if (link.status !== 'open') {
      box.innerHTML = '';
      return show(
        'error',
        link.status === 'expired' ? T.errors.PhotoUploadLinkExpired : T.errors.PhotoUploadLinkClosed,
      );
    }
    const left = Math.max(0, link.maxPhotos - link.photos);
    box.innerHTML = `
      <h2>${esc(link.title)}</h2>
      <p class="muted">${T.count.replace('{n}', link.photos).replace('{left}', left)}</p>
      <p class="muted small">${T.until.replace('{when}', S.when(link.expiresAt, T.locale))}</p>
      ${
        left
          ? `<label class="pill-btn" for="files">${T.choose}</label>
             <input id="files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
             <p class="muted small">${T.hint}</p>`
          : `<p class="alert notice">${T.full}</p>`
      }`;
    const input = document.getElementById('files');
    if (input) input.addEventListener('change', () => send([...input.files]));
  }

  // Several files, one after the other, in the order chosen: each its own command, each refusal kept with the file's name; the
  // photos that went in stay in.
  async function send(files) {
    const refused = [];
    let added = 0;
    for (const [i, file] of files.entries()) {
      show('notice', T.sending.replace('{i}', i + 1).replace('{n}', files.length));
      if (file.size > 10485760) {
        refused.push([file.name, T.errors.InvalidPhotoSize]);
        continue;
      }
      const made = await command(
        '/photo-upload-links/' + encodeURIComponent(secret) + '/photos?name=' + encodeURIComponent(file.name),
        { raw: await file.arrayBuffer(), quiet: true },
      );
      if (!made) return;
      if (made.status === 'SUCCESS') added++;
      else refused.push([file.name, made.message]);
    }
    await load();
    if (!refused.length) show('ok', added === 1 ? T.added : T.addedMany.replace('{n}', added));
    else
      show(
        'error',
        `${T.addedSome.replace('{n}', added)}<ul>${refused.map(([name, why]) => `<li><strong>${esc(name)}</strong> — ${why}</li>`).join('')}</ul>`,
      );
  }
})();
