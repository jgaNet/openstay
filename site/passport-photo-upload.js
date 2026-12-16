// The page a passport photo's upload link opens: whoever holds the link sets the photo of one passport from their device, without
// signing in, once. The secret is in the fragment (#…), so it reaches this page and never a server's log; the page reads the link
// (GET /passport-photo-upload-links/{secret}: whether it takes a photo, until when, whether one is set already), then sends the file
// chosen as one command (PUT /passport-photo-upload-links/{secret}/photo), and says whether it went in, and why not. The page
// decides nothing: a used, replaced or expired link and a file that is no photo are the API's word, in the page's.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, command } = S.page({ T, alertBox, loginHref: '../login/', onSignedOut: () => undefined });
  const box = document.getElementById('upload');
  const secret = decodeURIComponent(location.hash.replace(/^#/, ''));
  const link = '/passport-photo-upload-links/' + encodeURIComponent(secret);

  if (!S.api) return show('notice', T.prelaunch);
  if (!/^[A-Za-z0-9]{32,}$/.test(secret)) return show('error', T.errors.PassportPhotoUploadLinkNotFound);
  load();

  async function load() {
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call(link);
    if (r.status === 404) return void ((box.innerHTML = ''), show('error', T.errors.PassportPhotoUploadLinkNotFound));
    if (r.status !== 200) return void ((box.innerHTML = ''), show('error', T.network));
    const state = r.data;
    if (state.status !== 'open') {
      box.innerHTML = '';
      return show(
        'error',
        state.status === 'expired' ? T.errors.PassportPhotoUploadLinkExpired : T.errors.PassportPhotoUploadLinkClosed,
      );
    }
    box.innerHTML = `
      <p class="muted small">${T.until.replace('{when}', S.when(state.expiresAt, T.locale))}</p>
      ${state.hasPhoto ? `<p class="muted small">${T.replaces}</p>` : ''}
      <label class="pill-btn primary" for="file">${T.choose}</label>
      <input id="file" type="file" accept="image/jpeg,image/png,image/webp" hidden />
      <p class="muted small">${T.hint}</p>`;
    const input = document.getElementById('file');
    input.addEventListener('change', () => input.files[0] && send(input.files[0]));
  }

  async function send(file) {
    if (file.size > 5242880) return show('error', T.errors.PassportPhotoRefused);
    show('notice', T.sending);
    const made = await command(link + '/photo', { method: 'PUT', raw: await file.arrayBuffer(), quiet: true });
    if (!made) return;
    if (made.status !== 'SUCCESS') return show('error', made.message);
    box.innerHTML = `<p><a class="pill-btn" href="../passport/">${T.see}</a></p>`;
    show('ok', T.done);
  }
})();
