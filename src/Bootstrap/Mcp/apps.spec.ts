import {
  VIEWS,
  loadViewHtml,
  photoAddresses,
  photoOriginsOf,
  viewContent,
  viewMeta,
  calledByViewMeta,
  viewOutput,
  viewResource,
  asViewed,
  viewNamed,
  viewAt,
} from './apps';
import { loadExposures } from './exposure';
import { AMENITIES } from '@SharedKernel/Domain/Amenities';

/**
 * The views of the MCP Apps extension (ADR 135), without a server: the preview's resource and its policy, the origins its frame may
 * load images from, and what it leaves out of the answer and of the output schema alike.
 */
describe('the MCP Apps views', () => {
  const preview = VIEWS.find(view => view.name === 'listing-preview')!;

  it('are served under ui:// at a versioned address, each with an HTML file that is there', () => {
    for (const view of VIEWS) {
      expect(view.uri).toMatch(/^ui:\/\/akoste\/[a-z-]+-v\d+\.html$/);
      expect(loadViewHtml(view)).toMatch(/^<!doctype html>/i);
    }
    expect(new Set(VIEWS.map(view => view.uri)).size).toBe(VIEWS.length);
  });

  it('answer an earlier address of a view with the view as it is now, and no later one or other name (ADR 226)', () => {
    const trip = VIEWS.find(view => view.name === 'trip')!;
    const version = Number(/-v(\d+)\.html$/.exec(trip.uri)![1]);
    expect(viewAt(trip.uri)).toBe(trip);
    expect(viewAt(`ui://akoste/trip-v${version - 1}.html`)).toBe(trip);
    expect(viewAt('ui://akoste/trip-v1.html')).toBe(trip);
    expect(viewAt(`ui://akoste/trip-v${version + 1}.html`)).toBeUndefined();
    expect(viewAt('ui://akoste/nothing-v1.html')).toBeUndefined();
    expect(viewAt('ui://elsewhere/trip-v1.html')).toBeUndefined();
  });

  it('declare the site as the views’ domain to ChatGPT only, and only when it is given (ADR 226)', () => {
    expect(viewContent(preview, '', [], 'https://akoste.example')._meta['openai/widgetDomain']).toBe(
      'https://akoste.example',
    );
    expect(viewContent(preview, '', [], 'https://akoste.example')._meta.ui).not.toHaveProperty('domain');
    expect(viewContent(preview, '', [])._meta).not.toHaveProperty('openai/widgetDomain');
  });

  it('leave the host’s private arrival instructions out of the preview, from the schema and from the answer', () => {
    const output = {
      type: 'object',
      required: ['id', 'arrivalInstructions'],
      properties: { id: { type: 'string' }, arrivalInstructions: { type: ['string', 'null'] } },
    };
    expect(viewOutput(output, preview)).toEqual({
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    });
    expect(asViewed({ id: 'l1', arrivalInstructions: 'code 2468' }, preview)).toEqual({ id: 'l1' });
    expect(viewOutput(undefined, preview)).toBeUndefined();
  });

  it('link a tool to its view with the standard key, ChatGPT’s alias beside it, callable by the model and the view', () => {
    expect(viewMeta(preview)).toEqual({
      ui: { resourceUri: preview.uri, visibility: ['model', 'app'] },
      'openai/outputTemplate': preview.uri,
      'openai/widgetAccessible': true,
    });
  });

  it('declare a tool a view calls callable from a view, without a view of its own, and say nothing of one no view calls', () => {
    expect(calledByViewMeta('get_host_occupancy')).toEqual({
      ui: { visibility: ['model', 'app'] },
      'openai/widgetAccessible': true,
    });
    expect(calledByViewMeta('get_host_bookings')).toBeUndefined();
  });

  it('let a frame load images from the photos’ origins and nowhere else, connect nowhere, frame nothing', () => {
    const content = viewContent(preview, '<!doctype html>', ['https://storage.googleapis.com']);
    expect(content).toMatchObject({ uri: preview.uri, mimeType: 'text/html;profile=mcp-app', text: '<!doctype html>' });
    expect(content._meta).toEqual({
      ui: { csp: { connectDomains: [], resourceDomains: ['https://storage.googleapis.com'] }, prefersBorder: true },
      'openai/widgetCSP': { connect_domains: [], resource_domains: ['https://storage.googleapis.com'] },
      'openai/widgetPrefersBorder': true,
    });
    // The list's entry says the same, for a host that reads the policy there.
    expect(viewResource(preview, ['https://storage.googleapis.com'])._meta).toEqual(content._meta);
  });

  it('let the views that draw maps — the trip’s and the visit guide’s — load OpenStreetMap’s tiles beside the photos (ADR 187), and no other view', () => {
    const trip = viewNamed('trip')!;
    const policy = viewContent(trip, '', ['https://storage.googleapis.com'])._meta;
    expect(policy.ui).toEqual({
      csp: {
        connectDomains: [],
        resourceDomains: ['https://storage.googleapis.com', 'https://tile.openstreetmap.org'],
      },
      prefersBorder: true,
    });
    expect(policy['openai/widgetCSP']).toEqual({
      connect_domains: [],
      resource_domains: ['https://storage.googleapis.com', 'https://tile.openstreetmap.org'],
    });
    expect(VIEWS.filter(view => view.maps).map(view => view.name)).toEqual(['trip', 'visit-guide']);
    // The guide's steps carry their photo from Wikimedia Commons, which its frame loads too.
    expect(viewContent(viewNamed('visit-guide')!, '', [])._meta.ui).toMatchObject({
      csp: {
        resourceDomains: [
          'https://tile.openstreetmap.org',
          'https://upload.wikimedia.org',
          'https://thumb.wikimedia.org',
        ],
      },
    });
  });

  it('take the photos’ origins from where they are stored: the bucket, its CDN, or the stand-in on a loopback host', () => {
    expect(photoOriginsOf(photoAddresses({ gcsBucket: 'akoste-photos' }))).toEqual(['https://storage.googleapis.com']);
    expect(
      photoOriginsOf(photoAddresses({ gcsBucket: 'akoste-photos', gcsPublicUrl: 'https://photos.akoste.example/p' })),
    ).toEqual(['https://photos.akoste.example']);
    expect(photoOriginsOf(photoAddresses({ localBaseUrl: 'http://127.0.0.1:4000' }))).toEqual([
      'http://127.0.0.1:4000',
    ]);
    // Plain http elsewhere than on the machine, a scheme that is not the web's, or no address at all: no origin.
    expect(photoOriginsOf(['http://photos.example', 'javascript:alert(1)', 'not a url', undefined, ''])).toEqual([]);
    expect(photoOriginsOf(['https://a.example/x', 'https://a.example/y'])).toEqual(['https://a.example']);
  });

  it('are each served as one document: what they share is inlined, and nothing is loaded by address', () => {
    for (const view of VIEWS) {
      const html = loadViewHtml(view);
      expect(html).not.toMatch(/data-include/);
      expect(html).toMatch(/function akosteView\(/);
      expect(html).toContain('--os-accent');
      expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|@import|https?:\/\/(?!www\.w3\.org)/);
    }
  });

  it('build every view from text only: no markup from the answer, the bridge’s methods, no credential kept', () => {
    for (const view of VIEWS) {
      const html = loadViewHtml(view);
      expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
      for (const method of [
        'ui/initialize',
        'ui/notifications/initialized',
        'ui/notifications/tool-input',
        'ui/notifications/tool-result',
        'ui/notifications/host-context-changed',
        'ui/notifications/size-changed',
        'ui/request-display-mode',
        'ui/resource-teardown',
        'tools/call',
      ])
        expect([`'${method}'`, `"${method}"`].some(quoted => html.includes(quoted))).toBe(true);
      // The script itself handles no credential and keeps nothing of its own.
      const script = html.slice(html.indexOf('<script>'));
      expect(script).not.toMatch(/token|authorization|localStorage|sessionStorage|document\.cookie/i);
    }
  });

  it('keep, in the gallery, the photos and what names them, and nothing else', () => {
    const gallery = VIEWS.find(view => view.name === 'listing-gallery')!;
    const output = {
      type: 'object',
      required: ['id', 'title', 'status', 'photos', 'description', 'arrivalInstructions'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string' },
        photos: { type: 'array' },
        description: { type: 'string' },
        arrivalInstructions: { type: ['string', 'null'] },
      },
    };
    expect(viewOutput(output, gallery)).toEqual({
      type: 'object',
      required: ['id', 'title', 'status', 'photos'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string' },
        photos: { type: 'array' },
      },
    });
    expect(
      asViewed(
        { id: 'l1', title: 'T', status: 'draft', photos: [], description: 'd', arrivalInstructions: 'code' },
        gallery,
      ),
    ).toEqual({ id: 'l1', title: 'T', status: 'draft', photos: [] });
  });

  it('leave, in a booking’s summary, the digest that binds an approval and the other party’s contact', () => {
    const summary = VIEWS.find(view => view.name === 'booking-summary')!;
    const output = {
      type: 'object',
      required: ['id', 'lines', 'total', 'digest'],
      properties: {
        id: { type: 'string' },
        lines: { type: 'array' },
        total: { type: 'number' },
        digest: { type: 'string' },
        contact: { type: 'object' },
      },
    };
    expect(viewOutput(output, summary)).toEqual({
      type: 'object',
      required: ['id', 'lines', 'total'],
      properties: { id: { type: 'string' }, lines: { type: 'array' }, total: { type: 'number' } },
    });
    expect(
      asViewed({ id: 'b1', lines: [], total: 100, digest: 'sha', contact: { email: 'host@example.com' } }, summary),
    ).toEqual({ id: 'b1', lines: [], total: 100 });
  });

  it('book, pay and cancel nothing from the summary: the person’s request goes in the conversation', () => {
    const html = loadViewHtml(VIEWS.find(view => view.name === 'booking-summary')!);
    const script = html.slice(html.indexOf('<script>'));
    expect(script).toMatch(/['"]ui\/message['"]/);
    // The only tools the view calls are its own reads.
    expect(script).not.toMatch(/(create_booking|pay_booking|cancel_booking|confirm_booking|request_approval)\b/);
  });

  it('leave, in the host dashboard, the traveller’s contact out of each booking, from the schema and the answer', () => {
    const dashboard = VIEWS.find(view => view.name === 'host-dashboard')!;
    const output = {
      type: 'object',
      required: ['items'],
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'status'],
            properties: { id: { type: 'string' }, status: { type: 'string' }, contact: { type: 'object' } },
          },
        },
      },
    };
    expect(viewOutput(output, dashboard)).toEqual({
      type: 'object',
      required: ['items'],
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'status'],
            properties: { id: { type: 'string' }, status: { type: 'string' } },
          },
        },
      },
    });
    expect(
      asViewed({ items: [{ id: 'b1', status: 'confirmed', contact: { email: 'traveller@example.com' } }] }, dashboard),
    ).toEqual({ items: [{ id: 'b1', status: 'confirmed' }] });
  });

  it('call, from a view, only tools of the server, and never one that runs on an approval (ADR 100)', () => {
    const exposures = loadExposures(process.cwd());
    for (const view of VIEWS) {
      const html = loadViewHtml(view);
      const script = html.slice(html.lastIndexOf('<script>'));
      // Every tool name the view's own script names, in quotes (single in its source, double once bundled, ADR 232): the ones it
      // renders, reads beside, or runs.
      const named = new Set([...script.matchAll(/['"]([a-z]+(?:_[a-z]+)+)['"]/g)].map(match => match[1]));
      const called = exposures.filter(each => named.has(each.mcp.name)).map(each => each.mcp.name);
      if (view.name === 'photo-manager')
        expect(called).toEqual(expect.arrayContaining(['reorder_listing_photos', 'remove_listing_photo']));
      if (view.name === 'host-dashboard')
        expect(called).toEqual(expect.arrayContaining(['get_my_listings', 'get_host_occupancy']));
      for (const name of called) {
        const exposure = exposures.find(each => each.mcp.name === name);
        expect({ view: view.name, name, approval: exposure!.mcp.approval }).toEqual({
          view: view.name,
          name,
          approval: 'none',
        });
      }
    }
  });

  it('offer, in the editor, the amenities of the shared kernel’s list, in its order', () => {
    const html = loadViewHtml(VIEWS.find(view => view.name === 'listing-editor')!);
    const list = html.match(/const AMENITIES = (\[[^\]]*\]);/)![1];
    expect(JSON.parse(list.replace(/'/g, '"'))).toEqual([...AMENITIES]);
  });

  it('leave, in the preview, what binds an approval of the listing', () => {
    expect(asViewed({ id: 'l1', digest: 'sha' }, preview)).toEqual({ id: 'l1' });
  });

  it('never show, in the editor, what is private to the listing, nor what binds an approval', () => {
    const editor = VIEWS.find(view => view.name === 'listing-editor')!;
    expect(asViewed({ id: 'l1', title: 'T', arrivalInstructions: 'code 2468', digest: 'sha' }, editor)).toEqual({
      id: 'l1',
      title: 'T',
    });
  });
});
