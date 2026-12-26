// Traveller invoices (ADR 149), in a real browser (Chromium, through Playwright): a traveller asks for the invoice of a paid stay,
// addressed to whom they say, and reads it as printable sheets with its credit note; a host gives their invoicing details and reads
// what was issued in their name; the traveller corrects whom it is addressed to and reads the invoice that replaced it — in both languages, with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside is
// reached. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const API = 'https://api.akoste.exostic.com/v1';

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

let server;
let origin;
let browser;

before(async () => {
  server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(SITE, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end(await readFile(join(SITE, '404.html')));
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise(r => server?.close(r));
});

const SELLER = {
  name: 'Camille Martin',
  address: '3 rue des Lilas\n75011 Paris',
  registrationNumber: null,
  vatNumber: null,
  vatMention: 'TVA non applicable',
};
const DOCUMENT = {
  id: 'i1',
  kind: 'invoice',
  status: 'issued',
  number: '2026-0001',
  issuedAt: '2026-12-12T10:00:00.000Z',
  requestedAt: '2026-12-12T10:00:00.000Z',
  bookingId: 'b1',
  creditedNumber: null,
  replacesNumber: null,
  replacedByNumber: null,
  seller: SELLER,
  billedTo: { kind: 'company', name: 'Acme SAS', address: '1 avenue de la Gare, Lyon', vatNumber: 'FR00123' },
  stay: { checkIn: '2027-06-01', checkOut: '2027-06-03', guests: 2 },
  lines: [
    { label: 'Nights', amount: 20000 },
    { label: 'Cleaning fee', amount: 3000 },
  ],
  total: 23000,
  currency: 'EUR',
};
const NOTE = {
  ...DOCUMENT,
  id: 'i2',
  kind: 'credit-note',
  number: '2026-0002',
  creditedNumber: '2026-0001',
  lines: [{ label: 'Refund', amount: 5000 }],
  total: 5000,
};

/** The fake API's state: the booking, its invoice once asked for, the host's details, what was sent. */
function world({ invoice = null, details = null, refuse = null } = {}) {
  return {
    refuse,
    sent: [],
    invoice,
    details,
    booking: {
      id: 'b1',
      listingId: 'l1',
      travellerId: 't1',
      hostId: 'h1',
      checkIn: '2027-06-01',
      checkOut: '2027-06-03',
      guests: 2,
      children: 0,
      lines: [
        { label: 'Nights', for: 'host', amount: 20000 },
        { label: 'Cleaning fee', for: 'host', amount: 3000 },
      ],
      nightlyPrices: [],
      total: 23000,
      currency: 'EUR',
      cancellationPolicy: 'flexible',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      status: 'confirmed',
      payment: {
        id: 'p1',
        bookingId: 'b1',
        status: 'paid',
        amount: 23000,
        currency: 'EUR',
        fee: 300,
        refunded: 0,
        verified: true,
        disputed: false,
        transfer: null,
      },
    },
  };
}

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  const command = () => {
    w.sent.push({ method, path, body });
    return w.refuse ? json(422, { message: 'Refused', error: w.refuse }) : null;
  };
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/bookings/b1') return json(200, w.booking);
  if (method === 'GET' && path === '/listings/l1') return json(200, { id: 'l1', title: 'A cabin', city: 'Porto' });
  if (method === 'GET' && path === '/receipts/mine') return json(200, []);
  if (method === 'GET' && path === '/bookings/b1/arrival-instructions') return json(404, { message: 'Not yet' });
  if (method === 'GET' && path === '/bookings/b1/invoice')
    return w.invoice ? json(200, w.invoice) : json(404, { error: 'NotFound', message: 'No invoice' });
  if (method === 'POST' && path === '/bookings/b1/invoice') {
    const no = command();
    if (no) return no;
    w.invoice = { ...DOCUMENT, billedTo: { vatNumber: null, ...body.billedTo }, creditNotes: [] };
    return json(200, { invoiceId: 'i1', status: 'issued', number: '2026-0001' });
  }
  if (method === 'POST' && path === '/bookings/b1/invoice/correction') {
    const no = command();
    if (no) return no;
    const old = w.invoice;
    const billedTo = { vatNumber: null, ...body.billedTo };
    if (old.status === 'awaiting-host') {
      w.invoice = { ...old, billedTo };
      return json(200, { invoiceId: old.id, status: 'awaiting-host', number: null });
    }
    w.invoice = {
      ...DOCUMENT,
      id: 'i4',
      number: '2026-0004',
      replacesNumber: old.number,
      billedTo,
      creditNotes: [
        ...old.creditNotes,
        { ...NOTE, id: 'i3', number: '2026-0003', billedTo: old.billedTo, lines: [{ label: 'Cancellation', amount: 23000 }], total: 23000 }, // prettier-ignore
      ],
      replaced: [{ ...old, replacedByNumber: '2026-0004', creditNotes: undefined }],
    };
    return json(200, { invoiceId: 'i4', status: 'issued', number: '2026-0004' });
  }
  if (method === 'GET' && path === '/listings/mine') return json(200, []);
  if (method === 'GET' && path === '/establishments/mine') return json(200, []);
  if (method === 'GET' && path === '/listing-settings') return json(200, []);
  if (method === 'GET' && path === '/hosts/me/invoicing-details')
    return json(
      200,
      w.details ? { declared: true, ...w.details } : { declared: false, ...SELLER, name: '', address: '' },
    );
  if (method === 'GET' && path === '/hosts/me/invoices') return json(200, w.details ? [NOTE, DOCUMENT] : []);
  if (method === 'PUT' && path === '/hosts/me/invoicing-details') {
    const no = command();
    if (no) return no;
    w.details = { ...SELLER, registrationNumber: null, vatNumber: null, ...body };
    return json(200, { declared: true, ...w.details });
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, with every outside request answered by the fake API or mocked. */
async function open(path, { w = world(), wait } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      let body;
      try {
        body = request.postData() ? JSON.parse(request.postData()) : undefined;
      } catch {
        body = undefined;
      }
      const { status, data } = answer(w, request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined || data === null ? 'null' : JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  page.on('dialog', dialog => dialog.accept());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, errors, w };
}

/** axe's findings on the page, or on the part of it `scope` names (the host page's other tools are held elsewhere). */
async function axe(page, scope = null) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async scope => {
    const result = await window.axe.run(scope ? document.querySelector(scope) : document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  }, scope);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

for (const { prefix, lang, company, ask, done, see } of [
  { prefix: '', lang: 'fr', company: 'Une société', ask: 'Demander la facture', done: 'Votre facture est émise.', see: 'Voir et imprimer la facture' }, // prettier-ignore
  { prefix: '/en', lang: 'en', company: 'A company', ask: 'Ask for the invoice', done: 'Your invoice is issued.', see: 'See and print the invoice' }, // prettier-ignore
]) {
  test(`${lang}: a traveller asks for the invoice of a paid stay, addressed to a company`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/bookings/#b1`, { wait: '#invoice-form' });
    try {
      assert.deepEqual(await axe(page, '#invoice'), []);
      await page.check(`#invoice-form label:has-text("${company}") input`);
      await page.fill('#invoice-name', 'Acme SAS');
      await page.fill('#invoice-address', '1 avenue de la Gare, Lyon');
      await page.fill('#invoice-vat', 'FR00123');
      await page.click(`#invoice-form button:has-text("${ask}")`);
      await page.waitForSelector(`#alert:has-text("${done}")`);
      assert.deepEqual(w.sent.at(-1), {
        method: 'POST',
        path: '/bookings/b1/invoice',
        body: {
          billedTo: { kind: 'company', name: 'Acme SAS', address: '1 avenue de la Gare, Lyon', vatNumber: 'FR00123' },
        },
      });
      await page.waitForSelector(`#invoice a:has-text("${see}")`);
      assert.match(await page.getAttribute('#invoice a', 'href'), /\.\.\/invoice\/\?booking=b1/);
      await shot(page, `invoice-ask-${lang}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a refusal of the invoice is told in the page’s words', async () => {
  const { page, context, errors } = await open('/bookings/#b1', {
    w: world({ refuse: 'InvalidInvoiceAddressee' }),
    wait: '#invoice-form',
  });
  try {
    await page.fill('#invoice-name', 'A');
    await page.fill('#invoice-address', 'B');
    await page.click('#invoice-form button[type=submit]');
    await page.waitForSelector('#alert:has-text("une personne ou une société")');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const { prefix, lang, title, total, note } of [
  { prefix: '', lang: 'fr', title: 'Facture N° 2026-0001', total: /Total TTC\s*230,00\s€/, note: 'Avoir sur la facture n° 2026-0001' }, // prettier-ignore
  { prefix: '/en', lang: 'en', title: 'Invoice No. 2026-0001', total: /Total incl\. taxes\s*€230\.00/, note: 'Credit note against invoice 2026-0001' }, // prettier-ignore
]) {
  test(`${lang}: the invoice and its credit note read as printable sheets`, async () => {
    const { page, context, errors } = await open(`${prefix}/invoice/?booking=b1`, {
      w: world({ invoice: { ...DOCUMENT, creditNotes: [NOTE] } }),
      wait: '.invoice-sheet',
    });
    try {
      assert.equal(await page.locator('.invoice-sheet').count(), 2);
      assert.equal((await page.textContent('.invoice-sheet h2')).replace(/\s+/g, ' ').trim(), title);
      const first = await page.textContent('.invoice-sheet');
      assert.match(first, /Camille Martin/);
      assert.match(first, /Acme SAS/);
      assert.match(first, /FR00123/);
      assert.match(first, /TVA non applicable/);
      assert.match(first.replace(/\u202f|\u00a0/g, ' '), total);
      assert.match(await page.textContent('.invoice-sheet:nth-of-type(2)'), new RegExp(note));
      assert.equal(await page.isVisible('#print'), true);
      assert.deepEqual(await axe(page), []);
      await shot(page, `invoice-sheet-${lang}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

for (const { prefix, lang, correct, submit, done, replaces, cancels, replacedBy } of [
  { prefix: '', lang: 'fr', correct: 'Corriger le destinataire', submit: 'Corriger la facture', done: 'La facture n° 2026-0004 remplace la précédente', replaces: 'Annule et remplace la facture n° 2026-0001', cancels: 'Avoir annulant la facture n° 2026-0001', replacedBy: 'annulée et remplacée par la facture n° 2026-0004' }, // prettier-ignore
  { prefix: '/en', lang: 'en', correct: 'Correct the addressee', submit: 'Correct the invoice', done: 'Invoice 2026-0004 replaces the previous one', replaces: 'Cancels and replaces invoice 2026-0001', cancels: 'Credit note cancelling invoice 2026-0001', replacedBy: 'cancelled and replaced by invoice 2026-0004' }, // prettier-ignore
]) {
  test(`${lang}: a traveller corrects an issued invoice, which a credit note cancels and a new one replaces`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/bookings/#b1`, {
      w: world({ invoice: { ...DOCUMENT, creditNotes: [], replaced: [] } }),
      wait: '#invoice details',
    });
    try {
      await page.click(`#invoice summary:has-text("${correct}")`);
      assert.equal(await page.inputValue('#correction-name'), 'Acme SAS');
      assert.deepEqual(await axe(page, '#invoice'), []);
      await page.check('#correction-form input[value=person]');
      await page.fill('#correction-name', 'Jeanne Dupont');
      await page.fill('#correction-address', '8 quai Y, Nantes');
      await page.fill('#correction-vat', '');
      await page.click(`#correction-form button:has-text("${submit}")`);
      await page.waitForSelector(`#alert:has-text("${done}")`);
      assert.deepEqual(w.sent.at(-1), {
        method: 'POST',
        path: '/bookings/b1/invoice/correction',
        body: { billedTo: { kind: 'person', name: 'Jeanne Dupont', address: '8 quai Y, Nantes' } },
      });
      await shot(page, `invoice-correct-${lang}`);

      await page.goto(`${origin}${prefix}/invoice/?booking=b1`);
      await page.waitForSelector('.invoice-sheet');
      const sheets = await page.locator('.invoice-sheet').allTextContents();
      assert.equal(sheets.length, 3);
      assert.match(sheets[0], /Jeanne Dupont/);
      assert.match(sheets[0], new RegExp(replaces));
      assert.match(sheets[1], new RegExp(cancels));
      assert.match(sheets[2], /Acme SAS/);
      assert.match(sheets[2], new RegExp(replacedBy));
      assert.deepEqual(await axe(page), []);
      await shot(page, `invoice-corrected-sheets-${lang}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('an invoice that waits for its host is readdressed in place', async () => {
  const { page, context, w, errors } = await open('/bookings/#b1', {
    w: world({
      invoice: { ...DOCUMENT, status: 'awaiting-host', number: null, issuedAt: null, seller: null, creditNotes: [], replaced: [] }, // prettier-ignore
    }),
    wait: '#invoice details',
  });
  try {
    await page.click('#invoice summary');
    assert.match(await page.textContent('#invoice details'), /le destinataire est simplement remplacé/);
    await page.fill('#correction-name', 'Acme Group SAS');
    await page.click('#correction-form button[type=submit]');
    await page.waitForSelector('#alert:has-text("Le destinataire de votre facture est corrigé")');
    assert.equal(w.sent.at(-1).path, '/bookings/b1/invoice/correction');
    assert.equal(w.invoice.billedTo.name, 'Acme Group SAS');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an invoice that waits for its host says so, and prints nothing', async () => {
  const { page, context, errors } = await open('/invoice/?booking=b1', {
    w: world({
      invoice: { ...DOCUMENT, status: 'awaiting-host', number: null, issuedAt: null, seller: null, creditNotes: [] },
    }),
    wait: '#alert:not([hidden])',
  });
  try {
    assert.match(await page.textContent('#alert'), /attend les coordonnées de facturation/);
    assert.equal(await page.locator('.invoice-sheet').count(), 0);
    assert.equal(await page.isVisible('#print'), false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const { prefix, lang, save, saved, none } of [
  { prefix: '', lang: 'fr', save: 'Enregistrer mes coordonnées', saved: 'Vos coordonnées de facturation sont enregistrées', none: 'Vous n’avez pas encore renseigné' }, // prettier-ignore
  { prefix: '/en', lang: 'en', save: 'Save my details', saved: 'Your invoicing details are saved', none: 'You have not given your invoicing details yet' }, // prettier-ignore
]) {
  test(`${lang}: a host gives their invoicing details and reads what was issued in their name`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/host/#invoicing`, { wait: '#invoicing-form' });
    try {
      assert.match(await page.textContent('#invoicing'), new RegExp(none));
      assert.equal(await page.inputValue('#invoicing-vatMention'), 'TVA non applicable');
      assert.deepEqual(await axe(page, '#invoicing'), []);
      await page.fill('#invoicing-name', 'Camille Martin');
      await page.fill('#invoicing-address', '3 rue des Lilas, Paris');
      await page.fill('#invoicing-vatNumber', 'FR99');
      await page.click(`#invoicing-form button:has-text("${save}")`);
      await page.waitForSelector(`#alert:has-text("${saved}")`);
      assert.deepEqual(w.sent.at(-1), {
        method: 'PUT',
        path: '/hosts/me/invoicing-details',
        body: {
          name: 'Camille Martin',
          address: '3 rue des Lilas, Paris',
          vatNumber: 'FR99',
          vatMention: 'TVA non applicable',
        },
      });
      await page.waitForSelector('.issued-invoices li');
      assert.equal(await page.locator('.issued-invoices li').count(), 2);
      assert.match(await page.textContent('.issued-invoices'), /2026-0002/);
      await shot(page, `invoicing-host-${lang}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
