import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { JsonSchema } from './table';

/**
 * The views of the MCP Apps extension (ADR 135): a tool whose fragment names a view (`mcp.ui`) is rendered by the host, when the
 * host renders views, in a sandboxed frame that loads the view's HTML from a `ui://` resource and is handed the tool's result
 * over the standard bridge (JSON-RPC over `postMessage`). A view is presentation and nothing else: it shows what the tool
 * answered, and asks for more only through the host, by calling a tool of this server, which is held to the same fragment, the
 * same caller and the same scopes as a call of the model; it never sees a token, reads no database and decides no rule.
 *
 * What a view leaves out of the answer (`omit`) is left out of the tool's output schema and of its result alike, so that what the
 * model reads and what the frame shows are the same thing: a preview never carries what is private to the host side.
 */
export const UI_MIME_TYPE = 'text/html;profile=mcp-app';

export interface View {
  /** The name a fragment gives in `mcp.ui`. */
  name: string;
  /** The resource the host loads: a new URI for a change that breaks an older host's cached copy. */
  uri: string;
  title: string;
  description: string;
  /** The HTML file, relative to the repository's root: one self-contained document, its script and its styles inline. */
  file: string;
  /** The fields of the tool's answer the view leaves out, for the model as for the frame. */
  omit: string[];
}

export const VIEWS: View[] = [
  {
    name: 'listing-preview',
    uri: 'ui://openstay/listing-preview-v1.html',
    title: 'Listing preview',
    description:
      'A listing as travellers will see it: its photos in a gallery, its description, prices, amenities and rules',
    file: join('mcp-apps', 'listing-preview.html'),
    omit: ['arrivalInstructions'],
  },
];

export const viewNamed = (name: string): View | undefined => VIEWS.find(view => view.name === name);

/** What the server needs to serve the views: where the photos it answers are read, the only origin a frame may load from. */
export interface AppsOptions {
  /** The origins of the photos' addresses (`https://storage.googleapis.com`, the CDN, the local stand-in), asked at each read. */
  photoOrigins: () => string[];
  /** Where the views' HTML files are, the repository's root by default. */
  root?: string;
}

/** The output schema of a tool rendered by a view: the operation's, less what the view leaves out. */
export function viewOutput(output: JsonSchema | undefined, view: View): JsonSchema | undefined {
  if (!output) return output;
  const schema = output as { properties?: Record<string, unknown>; required?: string[] };
  if (!schema.properties) return output;
  const properties = Object.fromEntries(Object.entries(schema.properties).filter(([key]) => !view.omit.includes(key)));
  return {
    ...output,
    properties,
    ...(schema.required && { required: schema.required.filter(key => !view.omit.includes(key)) }),
  } as JsonSchema;
}

/** The answer as the view's tool gives it: the operation's, less what the view leaves out. */
export function withoutOmitted(data: Record<string, unknown>, view: View): Record<string, unknown> {
  for (const key of view.omit) delete data[key];
  return data;
}

/** The tool's `_meta` that links it to its view: the standard key, and ChatGPT's alias for it. */
export function viewMeta(view: View): Record<string, unknown> {
  return {
    ui: { resourceUri: view.uri, visibility: ['model', 'app'] },
    'openai/outputTemplate': view.uri,
  };
}

/** The resource of a view, as `resources/list` lists it. */
export function viewResource(view: View): {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: string;
} {
  return { uri: view.uri, name: view.name, title: view.title, description: view.description, mimeType: UI_MIME_TYPE };
}

/**
 * The origins a frame may load images from: each address's origin, https only (a local stand-in on http is allowed on a loopback
 * host, for development), deduplicated; an address that is not a URL is no origin.
 */
export function photoOriginsOf(addresses: (string | undefined)[]): string[] {
  const origins = new Set<string>();
  for (const address of addresses) {
    if (!address) continue;
    try {
      const url = new URL(address);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) origins.add(url.origin);
    } catch {
      // Not an address: nothing may be loaded from it.
    }
  }
  return [...origins];
}

/**
 * Where the photos are read, as the composition root stores them: the bucket's public address (its CDN when one is set), else the
 * local stand-in's, served by this server.
 */
export function photoAddresses(store: {
  gcsBucket?: string;
  gcsPublicUrl?: string;
  localBaseUrl?: string;
}): (string | undefined)[] {
  return [
    store.gcsBucket
      ? (store.gcsPublicUrl ?? `https://storage.googleapis.com/${encodeURIComponent(store.gcsBucket)}`)
      : undefined,
    store.localBaseUrl,
  ];
}

/**
 * The content of a view as `resources/read` answers it: the HTML, and under `_meta.ui` the policy the host builds the frame's
 * Content Security Policy from — images from the photos' origins and nowhere else, no connection of its own (the view reaches
 * the server through the host, never by `fetch`), no frame — and a border around it.
 */
export function viewContent(
  view: View,
  html: string,
  photoOrigins: string[],
): { uri: string; mimeType: string; text: string; _meta: Record<string, unknown> } {
  return {
    uri: view.uri,
    mimeType: UI_MIME_TYPE,
    text: html,
    _meta: {
      ui: { csp: { connectDomains: [], resourceDomains: [...photoOrigins] }, prefersBorder: true },
    },
  };
}

/** The HTML of a view, read once at start: a view that is not there is a server that cannot start. */
export function loadViewHtml(view: View, root = process.cwd()): string {
  return readFileSync(join(root, view.file), 'utf8');
}
