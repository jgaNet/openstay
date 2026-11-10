import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const MAX_BYTES = 5_242_880;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

/** A PDF whose bytes carry an email address and an IBAN: a file is passed on as uploaded, so neither is held back. */
const PDF = Buffer.concat([
  Buffer.from('%PDF-1.7\n', 'latin1'),
  Buffer.from('anna.b@mail.example.com FR76 3000 6000 0112 3456 7890 189\n', 'latin1'),
  Buffer.alloc(64, 0x41),
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(120, 0x07)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(80, 0x02)]);

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Attached {
  id: string;
  name: string;
  type: string;
  size: number;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops an application a test restarts from, so the afterEach does not stop it twice. */
async function stop(app: Application): Promise<void> {
  started.splice(started.indexOf(app), 1);
  await app.stop();
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Uploads a file to a conversation, as the body, under the name given. */
async function upload(app: Application, id: string, from: Account, name: string, content: Buffer) {
  return fetch(`${app.address}/${app.apiPrefix}/conversations/${id}/attachments?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${from.token}` },
    body: new Uint8Array(content),
  });
}

/** Uploads a file and answers its id, which the test expects to be given. */
async function uploaded(app: Application, id: string, from: Account, name: string, content: Buffer): Promise<string> {
  const response = await upload(app, id, from, name, content);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A file's download, as the viewer (or anonymously, without one) asks for it. */
async function download(app: Application, attachmentId: string, viewer?: Account): Promise<Response> {
  return send(app, 'GET', `/attachments/${attachmentId}`, undefined, viewer?.token);
}

async function bytesOf(response: Response): Promise<Buffer> {
  return Buffer.from(await response.arrayBuffer());
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

/** A published listing of the host. Each step is checked, so a set-up that is refused fails here. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** The listing moved into an organisation of the host, with a manager and a viewer in it. */
async function organised(app: Application, owner: Account, listingId: string) {
  const manager = await account(app, 'manager@example.com', ['traveller']);
  const viewer = await account(app, 'viewer@example.com', ['traveller']);
  const { id: orgId } = (await (
    await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token)
  ).json()) as { id: string };
  for (const [member, role] of [
    [manager, 'manager'],
    [viewer, 'viewer'],
  ] as const) {
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members`, { email: member.email, role }, owner.token)).status,
    ).toBe(201);
  }
  expect(
    (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token))
      .status,
  ).toBe(200);
  return { manager, viewer };
}

async function conversationWith(app: Application, guest: Account, listingId: string, text = 'Hello'): Promise<string> {
  const started_ = await send(app, 'POST', '/conversations', { listingId, text }, guest.token);
  expect(started_.status).toBe(201);
  return ((await started_.json()) as { id: string }).id;
}

interface MessageView {
  id: string;
  senderId: string;
  text: string;
  attachments: Attached[];
}

async function read(app: Application, id: string, viewer: Account): Promise<{ messages: MessageView[] }> {
  const response = await send(app, 'GET', `/conversations/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as { messages: MessageView[] };
}

/** Sends a message with the uploads, and checks it was written. */
async function sendWith(app: Application, id: string, from: Account, text: string, attachmentIds: string[]) {
  const response = await send(app, 'POST', `/conversations/${id}/messages`, { text, attachmentIds }, from.token);
  expect(response.status).toBe(201);
}

describe('uploading a file', () => {
  it('answers the id, type and size of a PDF, a JPEG and a PNG', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));

    for (const [name, content, type] of [
      ['id.pdf', PDF, 'application/pdf'],
      ['photo.jpg', JPEG, 'image/jpeg'],
      ['scan.png', PNG, 'image/png'],
    ] as const) {
      const response = await upload(app, id, guest, name, content);
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ id: expect.any(String), type, size: content.length });
    }
  });

  it('reads the type from the first bytes, never from the name: a PNG named plan.pdf is image/png', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));

    const response = await upload(app, id, guest, 'plan.pdf', PNG);
    expect(await response.json()).toMatchObject({ type: 'image/png', size: PNG.length });
  });

  it('refuses a file that is none of the three types, whatever its name, with 422', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));

    const notAFile = [
      Buffer.from('Just some text about the stay'),
      Buffer.from('%PDF'),
      Buffer.from([0xff, 0xd8]),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a]),
      Buffer.from('GIF89a'),
    ];
    for (const content of notAFile) {
      expect((await upload(app, id, guest, 'plan.pdf', content)).status).toBe(422);
    }
  });

  it('refuses an empty file with 422, and a file over 5 MB with 413, and takes one of exactly 5 MB', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));

    expect((await upload(app, id, guest, 'empty.pdf', Buffer.alloc(0))).status).toBe(422);
    expect((await upload(app, id, guest, 'big.png', Buffer.concat([PNG, Buffer.alloc(MAX_BYTES)]))).status).toBe(413);

    const largest = Buffer.concat([PNG, Buffer.alloc(MAX_BYTES - PNG.length)]);
    const response = await upload(app, id, guest, 'largest.png', largest);
    expect(await response.json()).toMatchObject({ type: 'image/png', size: MAX_BYTES });
  });

  it('refuses a name of 0 or 201 characters with 422, and takes one of 200, and a name missing with 400', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));

    expect((await upload(app, id, guest, '', PDF)).status).toBe(422);
    expect((await upload(app, id, guest, 'n'.repeat(201), PDF)).status).toBe(422);
    expect((await upload(app, id, guest, 'n'.repeat(200), PDF)).status).toBe(201);

    const unnamed = await fetch(`${app.address}/${app.apiPrefix}/conversations/${id}/attachments`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${guest.token}` },
      body: new Uint8Array(PDF),
    });
    expect(unnamed.status).toBe(400);
  });

  it('is open to whoever writes in the conversation, and refused to a viewer (403) or anyone else (404)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const { manager, viewer } = await organised(app, owner, listingId);
    const id = await conversationWith(app, guest, listingId);
    const stranger = await traveller(app, 'stranger@example.com');

    for (const writer of [guest, owner, manager]) {
      expect((await upload(app, id, writer, 'plan.pdf', PDF)).status).toBe(201);
    }
    expect((await upload(app, id, viewer, 'plan.pdf', PDF)).status).toBe(403);
    expect((await upload(app, id, stranger, 'plan.pdf', PDF)).status).toBe(404);
    expect(
      (
        await fetch(`${app.address}/${app.apiPrefix}/conversations/${id}/attachments?name=plan.pdf`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: new Uint8Array(PDF),
        })
      ).status,
    ).toBe(401);
  });

  it('is refused to a traveller of a listing it may no longer write to (404)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await conversationWith(app, guest, listingId);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, owner.token)).status).toBe(200);

    expect((await upload(app, id, guest, 'plan.pdf', PDF)).status).toBe(404);
  });
});

describe('sending attachments with a message', () => {
  it('sends uploads with a message, and reads them with the conversation, in the order listed', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));
    const scan = await uploaded(app, id, guest, 'scan.png', PNG);
    const pdf = await uploaded(app, id, guest, 'id.pdf', PDF);

    await sendWith(app, id, guest, 'Here are my documents', [pdf, scan]);

    const { messages } = await read(app, id, owner);
    expect(messages[0].attachments).toEqual([]);
    expect(messages[1]).toMatchObject({ text: 'Here are my documents', senderId: guest.id });
    expect(messages[1].attachments).toEqual([
      { id: pdf, name: 'id.pdf', type: 'application/pdf', size: PDF.length },
      { id: scan, name: 'scan.png', type: 'image/png', size: PNG.length },
    ]);
  });

  it('refuses a file already sent (409), and writes no message', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));
    const scan = await uploaded(app, id, guest, 'scan.png', PNG);
    await sendWith(app, id, guest, 'Once', [scan]);

    const again = await send(
      app,
      'POST',
      `/conversations/${id}/messages`,
      { text: 'Twice', attachmentIds: [scan] },
      guest.token,
    );
    expect(again.status).toBe(409);
    expect((await read(app, id, owner)).messages.map(message => message.text)).toEqual(['Hello', 'Once']);
  });

  it('refuses a file listed twice (409), and one that is not the sender’s own upload here (404), writing no message', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await conversationWith(app, guest, listingId);
    const otherGuest = await traveller(app, 'other@example.com');
    const other = await conversationWith(app, otherGuest, listingId, 'Elsewhere');
    const mine = await uploaded(app, id, guest, 'plan.pdf', PDF);
    const hostsOwn = await uploaded(app, id, owner, 'access.pdf', PDF);
    const elsewhere = await uploaded(app, other, otherGuest, 'else.pdf', PDF);

    const listed = (attachmentIds: string[]) =>
      send(app, 'POST', `/conversations/${id}/messages`, { text: 'Sending', attachmentIds }, guest.token);
    expect((await listed([mine, mine])).status).toBe(409);
    expect((await listed([mine, hostsOwn])).status).toBe(404);
    expect((await listed([elsewhere])).status).toBe(404);
    expect((await listed(['00000000-0000-0000-0000-000000000000'])).status).toBe(404);

    expect((await read(app, id, owner)).messages.map(message => message.text)).toEqual(['Hello']);
    await sendWith(app, id, guest, 'Later', [mine]);
    expect((await read(app, id, owner)).messages.at(-1)?.attachments.map(file => file.id)).toEqual([mine]);
  });

  it('still needs the message’s text, 1 to 2,000 characters, when it carries a file', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));
    const scan = await uploaded(app, id, guest, 'scan.png', PNG);

    expect(
      (await send(app, 'POST', `/conversations/${id}/messages`, { attachmentIds: [scan] }, guest.token)).status,
    ).toBe(400);
    expect(
      (await send(app, 'POST', `/conversations/${id}/messages`, { text: '', attachmentIds: [scan] }, guest.token))
        .status,
    ).toBe(400);
  });

  it('lets the host side send its own uploads with its messages', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));
    const access = await uploaded(app, id, owner, 'access.pdf', PDF);

    await sendWith(app, id, owner, 'The access plan', [access]);
    expect((await read(app, id, guest)).messages.at(-1)).toMatchObject({
      senderId: owner.id,
      attachments: [{ id: access, name: 'access.pdf', type: 'application/pdf', size: PDF.length }],
    });
  });
});

describe('downloading a file', () => {
  it('lets only the uploader download a file until it is sent: anyone else gets 404, and no sign-in gets 401', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await conversationWith(app, guest, listingId);
    const scan = await uploaded(app, id, guest, 'scan.png', PNG);
    const stranger = await traveller(app, 'stranger@example.com');

    const own = await download(app, scan, guest);
    expect(own.status).toBe(200);
    expect(own.headers.get('content-type')).toBe('image/png');
    expect((await bytesOf(own)).equals(PNG)).toBe(true);

    expect((await download(app, scan, owner)).status).toBe(404);
    expect((await download(app, scan, stranger)).status).toBe(404);
    expect((await download(app, scan)).status).toBe(401);
  });

  it('lets everyone who reads the conversation download a sent file, byte for byte, with its type', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const { manager, viewer } = await organised(app, owner, listingId);
    const id = await conversationWith(app, guest, listingId);
    const pdf = await uploaded(app, id, guest, 'id.pdf', PDF);
    await sendWith(app, id, guest, 'Passport scan', [pdf]);

    for (const reader of [guest, owner, manager, viewer]) {
      const response = await download(app, pdf, reader);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/pdf');
      expect((await bytesOf(response)).equals(PDF)).toBe(true);
    }
  });

  it('hides a sent file from anyone who may not read its conversation: 404', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));
    const jpeg = await uploaded(app, id, guest, 'photo.jpg', JPEG);
    await sendWith(app, id, guest, 'Photo', [jpeg]);
    const stranger = await traveller(app, 'stranger@example.com');

    expect((await download(app, jpeg, stranger)).status).toBe(404);
    expect((await download(app, '00000000-0000-0000-0000-000000000000', guest)).status).toBe(404);
  });

  it('passes a file on as uploaded: the contact details in it are not held back from the traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await conversationWith(app, guest, await published(app, owner));
    const access = await uploaded(app, id, owner, 'access.pdf', PDF);
    await sendWith(app, id, owner, 'Details in the file', [access]);

    expect((await bytesOf(await download(app, access, guest))).equals(PDF)).toBe(true);
  });

  it('keeps a file across servers on the same database, and after a restart', async () => {
    const first = await start();
    const owner = await host(first);
    const guest = await traveller(first);
    const id = await conversationWith(first, guest, await published(first, owner));
    const scan = await uploaded(first, id, guest, 'scan.png', PNG);

    // A second server on the same database sends the file and downloads it, while the first still runs.
    const second = await start();
    await sendWith(second, id, guest, 'Scan attached', [scan]);
    const fromSecond = await download(second, scan, owner);
    expect(fromSecond.status).toBe(200);
    expect((await bytesOf(fromSecond)).equals(PNG)).toBe(true);

    await stop(first);
    await stop(second);

    const restarted = await start();
    const fromRestarted = await download(restarted, scan, guest);
    expect(fromRestarted.headers.get('content-type')).toBe('image/png');
    expect((await bytesOf(fromRestarted)).equals(PNG)).toBe(true);
    expect((await read(restarted, id, owner)).messages.at(-1)?.attachments).toEqual([
      { id: scan, name: 'scan.png', type: 'image/png', size: PNG.length },
    ]);
  });
});
