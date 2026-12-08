import { readFileSync } from 'node:fs';

import {
  VIEWS,
  loadViewHtml,
  photoAddresses,
  photoOriginsOf,
  viewContent,
  viewMeta,
  viewOutput,
  withoutOmitted,
} from './apps';

/**
 * The views of the MCP Apps extension (ADR 135), without a server: the preview's resource and its policy, the origins its frame may
 * load images from, and what it leaves out of the answer and of the output schema alike.
 */
describe('the MCP Apps views', () => {
  const preview = VIEWS.find(view => view.name === 'listing-preview')!;

  it('are served under ui:// at a versioned address, each with an HTML file that is there', () => {
    for (const view of VIEWS) {
      expect(view.uri).toMatch(/^ui:\/\/openstay\/[a-z-]+-v\d+\.html$/);
      expect(loadViewHtml(view)).toMatch(/^<!doctype html>/i);
    }
    expect(new Set(VIEWS.map(view => view.uri)).size).toBe(VIEWS.length);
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
    expect(withoutOmitted({ id: 'l1', arrivalInstructions: 'code 2468' }, preview)).toEqual({ id: 'l1' });
    expect(viewOutput(undefined, preview)).toBeUndefined();
  });

  it('link a tool to its view with the standard key, ChatGPT’s alias beside it, callable by the model and the view', () => {
    expect(viewMeta(preview)).toEqual({
      ui: { resourceUri: preview.uri, visibility: ['model', 'app'] },
      'openai/outputTemplate': preview.uri,
    });
  });

  it('let a frame load images from the photos’ origins and nowhere else, connect nowhere, frame nothing', () => {
    const content = viewContent(preview, '<!doctype html>', ['https://storage.googleapis.com']);
    expect(content).toMatchObject({ uri: preview.uri, mimeType: 'text/html;profile=mcp-app', text: '<!doctype html>' });
    expect(content._meta).toEqual({
      ui: { csp: { connectDomains: [], resourceDomains: ['https://storage.googleapis.com'] }, prefersBorder: true },
    });
  });

  it('take the photos’ origins from where they are stored: the bucket, its CDN, or the stand-in on a loopback host', () => {
    expect(photoOriginsOf(photoAddresses({ gcsBucket: 'openstay-photos' }))).toEqual([
      'https://storage.googleapis.com',
    ]);
    expect(
      photoOriginsOf(
        photoAddresses({ gcsBucket: 'openstay-photos', gcsPublicUrl: 'https://photos.openstay.example/p' }),
      ),
    ).toEqual(['https://photos.openstay.example']);
    expect(photoOriginsOf(photoAddresses({ localBaseUrl: 'http://127.0.0.1:4000' }))).toEqual([
      'http://127.0.0.1:4000',
    ]);
    // Plain http elsewhere than on the machine, a scheme that is not the web's, or no address at all: no origin.
    expect(photoOriginsOf(['http://photos.example', 'javascript:alert(1)', 'not a url', undefined, ''])).toEqual([]);
    expect(photoOriginsOf(['https://a.example/x', 'https://a.example/y'])).toEqual(['https://a.example']);
  });

  it('build the preview from text only: no markup from the answer, no address of its own, the bridge’s methods', () => {
    const html = readFileSync(preview.file, 'utf8');
    expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|@import|https?:\/\/(?!www\.w3\.org)/);
    for (const method of [
      'ui/initialize',
      'ui/notifications/initialized',
      'ui/notifications/tool-input',
      'ui/notifications/tool-result',
      'ui/notifications/host-context-changed',
      'ui/notifications/size-changed',
      'ui/resource-teardown',
      'tools/call',
    ])
      expect(html).toContain(`'${method}'`);
    // The script itself handles no credential and keeps nothing of its own.
    const script = html.slice(html.indexOf('<script>'));
    expect(script).not.toMatch(/token|authorization|localStorage|sessionStorage|document\.cookie/i);
  });
});
