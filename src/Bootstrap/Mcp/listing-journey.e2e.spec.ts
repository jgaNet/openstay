import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { Result } from '@Architecture/Domain';
import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { AddressNotFound } from '@Contexts/Listings/Application/GeocodingExceptions';
import { IAddressGeocoder } from '@Contexts/Listings/Application/Ports/IAddressGeocoder';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';

/**
 * A host's listing created through an assistant, step by step, as on 6 December 2026 for Châtelaillon-Plage: the checklist the
 * assistant follows (`get_listing_checklist`), and the tools it calls on the way — a draft in the host's language, a place
 * from its address, a description with its text and its rooms, the amenities refused by name, the default language, and the
 * approval of the publication asked under the listing's own scope (ADR 116). The geocoder is a fake: the suite asks no network.
 */
let app: FastifyApplication;
let api: string;
const exposures = loadExposures(process.cwd());

const SEA_FRONT = '12 boulevard de la Mer, 17340 Châtelaillon-Plage';
const geocoder: IAddressGeocoder = {
  async locate(address) {
    return address === SEA_FRONT
      ? Result.ok({ latitude: 46.081523, longitude: -1.095782, city: 'Châtelaillon-Plage', postalCode: '17340' })
      : Result.fail(new AddressNotFound(address));
  },
};

beforeAll(async () => {
  app = await createApplication({ geocoder });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string): Promise<{ status: string; error?: string }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; error?: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function mcp(session: McpSession): Promise<{ client: Client; close(): Promise<void> }> {
  const server = new AkosteMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'akoste', version: 'test' },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'akoste-suite', version: 'test' });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

type Checklist = {
  listingId: string | null;
  digest: string | null;
  language: string;
  progress: { done: number; total: number };
  steps: { key: string; state: string; required: boolean; current: Record<string, unknown>; tool: string }[];
  publishBlockers: { code: string; resolvedBy: string }[];
  next: {
    step: string;
    question: string;
    kind: string;
    options?: { value: string; label: string }[];
    fields?: { name: string }[];
  } | null;
  preview: { url: string; coverPhoto: string | null; summary: string } | null;
  links: { edit: string; photos: string; preview: string };
};

const structured = (result: unknown) =>
  (result as { structuredContent?: unknown }).structuredContent as Record<string, unknown>;
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });
const stateOf = (checklist: Checklist, key: string) => checklist.steps.find(step => step.key === key)?.state;

describe('a listing created through an assistant (get_listing_checklist)', () => {
  it('guides the journey from before the draft to the publication, step by step, in the host’s language', async () => {
    const host = await account(`journey-${Date.now()}@example.com`, ['host']);
    await request('PUT', '/accounts/me/language', { language: 'fr' }, host.token);
    const { client, close } = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'claude-ai', scopes: ['accommodation:read', 'accommodation:write'] },
    });
    const checklist = async (args: Record<string, unknown> = {}) => {
      const answered = await client.callTool({ name: 'get_listing_checklist', arguments: args });
      expect(answered.isError).toBeFalsy();
      return structured(answered) as unknown as Checklist;
    };

    // Before the draft: the first question asks what drafting needs, in French when asked so.
    const before = await checklist({ language: 'fr-FR' });
    expect(before).toMatchObject({
      listingId: null,
      language: 'fr',
      preview: null,
      next: { step: 'location', kind: 'address' },
    });
    // A home already let elsewhere starts from its listing there: the host pastes it or gives its link, which the assistant reads.
    expect(before.next!.question).toContain('coller sa description ou donner le lien de son annonce');
    // The instructions send the assistant to the guide's host topic, which says Akoste never fetches that page (ADR 206).
    expect(client.getInstructions()).toContain('another site’s listing, which Akoste never fetches');
    const hostGuide = await client.callTool({ name: 'get_akoste_guide', arguments: { topic: 'host' } });
    expect(JSON.stringify(hostGuide.structuredContent)).toContain('Akoste never fetches it');
    expect(before.next!.fields!.map(field => field.name)).toEqual([
      'address',
      'capacity',
      'nightlyPrice',
      'cleaningFee',
    ]);
    expect(before.steps.map(step => step.key)).toEqual([
      'location',
      'layout',
      'amenities',
      'settings',
      'pricing',
      'rules',
      'texts',
      'photos',
      'registration',
      'arrival',
      'visibility',
      'review',
    ]);

    // The draft is written in the host's language when none is given (it was English, whatever was asked).
    const drafted = structured(
      await client.callTool({
        name: 'draft_listing',
        arguments: {
          title: 'Maison face à la mer',
          city: 'Châtelaillon-Plage',
          capacity: 6,
          nightlyPrice: 14000,
          cleaningFee: 5000,
          cancellationPolicy: 'moderate',
        },
      }),
    ) as { id: string; defaultLanguage: string };
    expect(drafted.defaultLanguage).toBe('fr');
    const listingId = drafted.id;

    let now = await checklist({ listingId });
    expect(now.language).toBe('fr');
    expect(now.next).toMatchObject({ step: 'location', question: 'Où se trouve le logement ? (adresse complète)' });
    expect(stateOf(now, 'pricing')).toBe('done');
    expect(stateOf(now, 'rules')).toBe('defaulted');
    expect(now.publishBlockers).toEqual([]);

    // The place, from its address; an address the geocoder cannot place is refused by name.
    expect(
      refusal(await client.callTool({ name: 'locate_listing', arguments: { listingId, address: 'nulle part' } })),
    ).toMatchObject({ error: 'AddressNotFound' });
    const placed = structured(
      await client.callTool({ name: 'locate_listing', arguments: { listingId, address: SEA_FRONT } }),
    ) as { location: { latitude: number; longitude: number } };
    expect(placed.location).toMatchObject({ latitude: 46.081523, longitude: -1.095782 });
    now = await checklist({ listingId });
    expect(stateOf(now, 'location')).toBe('done');
    expect(now.next).toMatchObject({ step: 'layout', kind: 'number' });

    // The rooms and the text, through describe_listing; a count out of range is refused naming it.
    const description = {
      listingId,
      title: 'Maison face à la mer',
      city: 'Châtelaillon-Plage',
      capacity: 6,
      nightlyPrice: 14000,
      cleaningFee: 5000,
      cancellationPolicy: 'moderate',
    };
    expect(
      refusal(await client.callTool({ name: 'describe_listing', arguments: { ...description, beds: 99 } })),
    ).toMatchObject({ error: 'InvalidRoomCount' });
    const described = structured(
      await client.callTool({
        name: 'describe_listing',
        arguments: {
          ...description,
          description: 'Une maison sur le front de mer, à deux pas de la plage.',
          bedrooms: 3,
          beds: 4,
          bathrooms: 2,
        },
      }),
    );
    expect(described).toMatchObject({
      bedrooms: 3,
      beds: 4,
      bathrooms: 2,
      description: 'Une maison sur le front de mer, à deux pas de la plage.',
    });
    now = await checklist({ listingId });
    expect([stateOf(now, 'layout'), stateOf(now, 'texts')]).toEqual(['done', 'done']);

    // The amenities: the options are the list, the garden in it; an unknown one is refused naming the value.
    expect(now.next).toMatchObject({ step: 'amenities', kind: 'multi_choice' });
    expect(now.next!.options).toContainEqual({ value: 'garden', label: 'Jardin' });
    const unknown = refusal(
      await client.callTool({ name: 'declare_amenities', arguments: { listingId, amenities: ['wifi', 'sauna'] } }),
    );
    expect(unknown).toMatchObject({ error: 'UnknownAmenity' });
    expect(unknown!.message).toContain('"sauna"');
    expect(unknown!.message).toContain('garden');
    await client.callTool({ name: 'declare_amenities', arguments: { listingId, amenities: ['wifi', 'garden'] } });

    // The settings (ADR 122): optional, asked next, the countryside among the options, in the host's language.
    now = await checklist({ listingId });
    expect(now.next).toMatchObject({ step: 'settings', kind: 'multi_choice' });
    expect(now.next!.options).toContainEqual({ value: 'countryside', label: 'Campagne' });
    const moon = refusal(
      await client.callTool({ name: 'declare_settings', arguments: { listingId, settings: ['countryside', 'moon'] } }),
    );
    expect(moon).toMatchObject({ error: 'UnknownSetting' });
    await client.callTool({ name: 'declare_settings', arguments: { listingId, settings: ['countryside', 'village'] } });

    // The rules: defaulted until the host keeps them, then done.
    now = await checklist({ listingId });
    expect(now.next).toMatchObject({ step: 'rules', kind: 'confirm' });
    await client.callTool({
      name: 'declare_house_rules',
      arguments: {
        listingId,
        pets: false,
        smoking: false,
        events: false,
        checkInFrom: '15:00',
        checkOutBefore: '11:00',
      },
    });

    // The photos: an upload on the site, which the host may leave for later; the arrival instructions too; then the review.
    now = await checklist({ listingId });
    expect(now.next).toMatchObject({ step: 'photos', kind: 'upload' });
    expect(now.links.photos).toContain(listingId);
    // A photo the tool cannot fetch (a file on the host's device, a private address) is refused with an upload link opened for the
    // listing (ADR 130): the host adds it from their device without signing in; each refusal opens a new one.
    for (const url of ['file:///Users/host/Pictures/mer.jpg', 'https://192.168.1.10/mer.jpg']) {
      const notFetched = refusal(await client.callTool({ name: 'add_listing_photo', arguments: { listingId, url } }));
      expect(notFetched).toMatchObject({
        error: 'PhotoUrlNotAllowed',
        uploadPage: expect.stringMatching(/\/photos\/#[0-9a-f]{40}$/),
      });
      expect(notFetched!.message).toContain(notFetched!.uploadPage);
    }
    const link = await client.callTool({ name: 'open_photo_upload_link', arguments: { listingId } });
    expect(link.structuredContent).toMatchObject({ url: expect.stringMatching(/\/photos\/#[0-9a-f]{40}$/) });
    now = await checklist({ listingId, skip: ['photos'] });
    expect(now.next).toMatchObject({ step: 'arrival', kind: 'text' });
    now = await checklist({ listingId, skip: ['photos', 'arrival'] });
    expect(now.next).toMatchObject({ step: 'visibility', kind: 'choice', suggested: { value: 'listed' } });
    // The host keeps it listed: the default, confirmed, is the step answered.
    await client.callTool({ name: 'set_listing_visibility', arguments: { listingId, visibility: 'listed' } });
    now = await checklist({ listingId, skip: ['photos', 'arrival'] });
    expect(now.next).toMatchObject({ step: 'review', kind: 'confirm' });
    expect(now.progress).toEqual({ done: 9, total: 12 });
    // The preview the host is shown before approving: the listing in their words, and its page as travellers will see it.
    expect(now.links.preview).toMatch(new RegExp(`/listing/#${listingId}$`));
    expect(now.next).toMatchObject({ url: now.links.preview });
    expect(now.preview).toMatchObject({ url: now.links.preview, coverPhoto: null });
    const summary = now.preview!.summary.replace(/\u202f|\u00a0/g, ' ');
    expect(summary).toContain(
      '**Maison face à la mer** · Châtelaillon-Plage\n6 voyageurs · 3 chambres · 4 lits · 2 salles de bain',
    );
    expect(summary).toContain('Une maison sur le front de mer, à deux pas de la plage.');
    expect(summary).toContain('- Prix : 140,00 € par nuit, ménage 50,00 €');
    expect(summary).toContain('- Équipements : Wifi, Jardin');
    expect(summary).toContain('- Recherche : listée dans la recherche');
    expect(summary).toContain(`La fiche telle que les voyageurs la verront : ${now.links.preview}`);

    // REST answers the same checklist (parity).
    const rest = await request('GET', `/listings/${listingId}/checklist?skip=photos,arrival`, undefined, host.token);
    expect(rest.status).toBe(200);
    expect(await rest.json()).toEqual(now);

    // The publication's approval is asked under the listing's own scope: no profile:write (ADR 116).
    const approval = await client.callTool({
      name: 'request_approval',
      arguments: {
        operation: 'PublishListing',
        intentionId: listingId,
        digest: now.digest,
        expiresAt: new Date(Date.now() + 1800_000).toISOString(),
      },
    });
    expect(approval.isError).toBeFalsy();
    expect(structured(approval)).toMatchObject({ id: expect.any(String) });
    await close();
  });

  it('keeps the body’s language when a listing’s default language is set (it is not the language of the answer)', async () => {
    const host = await account(`default-language-${Date.now()}@example.com`, ['host']);
    const { client, close } = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'claude-ai', scopes: ['accommodation:read', 'accommodation:write'] },
    });
    const drafted = structured(
      await client.callTool({
        name: 'draft_listing',
        arguments: {
          title: 'A house by the sea',
          city: 'Châtelaillon-Plage',
          capacity: 4,
          nightlyPrice: 12000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
          defaultLanguage: 'en',
        },
      }),
    ) as { id: string; defaultLanguage: string };
    expect(drafted.defaultLanguage).toBe('en');
    await client.callTool({
      name: 'translate_listing',
      arguments: {
        listingId: drafted.id,
        translationLanguage: 'fr',
        title: 'Une maison au bord de la mer',
        description: 'Face à la plage.',
      },
    });
    for (const language of ['fr', 'fr-FR'] as const) {
      const set = await client.callTool({
        name: 'set_listing_default_language',
        arguments: { listingId: drafted.id, language },
      });
      if (language === 'fr') {
        expect(set.isError).toBeFalsy();
        expect(structured(set)).toMatchObject({ defaultLanguage: 'fr', title: 'Une maison au bord de la mer' });
      } else {
        // fr-FR is a language tag, and the listing has no text in it: refused for that, never as an invalid language.
        expect(refusal(set)).toMatchObject({ error: 'NoTextInLanguage' });
      }
    }
    await close();
  });

  it('holds request_approval to the scope of the operation it names, and refuses one that runs on no approval', async () => {
    const host = await account(`approval-scope-${Date.now()}@example.com`, ['host']);
    const draft = (await (
      await request(
        'POST',
        '/listings',
        {
          title: 'A draft',
          city: 'Nantes',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).json()) as { operationId: string };
    await settled(draft.operationId, host.token);
    const asking = (scopes: string[], operation: string) =>
      mcp({
        auth: { subjectId: host.id, role: 'USER' },
        agent: { clientId: `agent-${scopes.join('-')}`, scopes },
      }).then(async ({ client, close }) => {
        const answered = await client.callTool({
          name: 'request_approval',
          arguments: {
            operation,
            intentionId: 'whatever',
            digest: 'whatever',
            expiresAt: new Date(Date.now() + 1800_000).toISOString(),
          },
        });
        await close();
        return answered;
      });

    expect(refusal(await asking(['booking:write'], 'PublishListing'))).toMatchObject({
      error: 'InsufficientScope',
      scope: 'accommodation:write',
    });
    expect(refusal(await asking(['accommodation:write'], 'BookStay'))).toMatchObject({
      error: 'InsufficientScope',
      scope: 'booking:write',
    });
    expect(refusal(await asking(['accommodation:write'], 'DescribeListing'))).toMatchObject({
      error: 'InvalidInput',
      status: 400,
    });
    expect((await asking(['accommodation:write'], 'PublishListing')).isError).toBeFalsy();
  });

  it('refuses the checklist of a listing to anyone but its host, and answers 401 over REST without a caller', async () => {
    const host = await account(`checklist-owner-${Date.now()}@example.com`, ['host']);
    const stranger = await account(`checklist-stranger-${Date.now()}@example.com`, ['host']);
    const accepted = (await (
      await request(
        'POST',
        '/listings',
        {
          title: 'Mine',
          city: 'Lyon',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).json()) as { operationId: string };
    const record = (await (
      await fetch(`${api}/operations/${accepted.operationId}`, { headers: { authorization: `Bearer ${host.token}` } })
    ).json()) as { result?: { id: string } };
    const id =
      record.result?.id ??
      ((await settled(accepted.operationId, host.token)) as { result?: { id: string } }).result!.id;

    expect((await request('GET', `/listings/${id}/checklist`, undefined, stranger.token)).status).toBe(404);
    expect((await request('GET', `/listings/${id}/checklist`)).status).toBe(401);
    expect((await request('GET', `/listings/${id}/checklist`, undefined, host.token)).status).toBe(200);
  });
});
