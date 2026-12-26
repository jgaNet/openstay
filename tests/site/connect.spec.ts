import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

/**
 * The /connect page (web/static/connect/, web/static/en/connect/) held without a browser: its registry of assistants, the install
 * links it builds, its translations, the prompts it may show, its HTML's SEO and its colour pairs. The browser suite
 * (connect.browser.mjs, `yarn test:web`) holds what only a browser can: rendering, keyboard, clipboard, axe.
 */

const ROOT = process.cwd();
const SITE = join(ROOT, 'web', 'static');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

interface Config {
  mcpUrl: string;
  chatgptAppUrl?: string;
  connectorName?: string;
  features?: Record<string, boolean>;
}
interface Integration {
  id: string;
  name?: string;
  vendor?: string;
  manualSetupAvailable?: boolean;
  resolve?: (config: Config) => { status: string; installUrl?: string };
  status?: string;
  installUrl?: string;
}
interface Prompt {
  id: string;
  audience: string;
  tools: string[];
  signIn?: boolean;
}
interface Registry {
  CONFIG: Config;
  STATUSES: string[];
  INTEGRATIONS: Integration[];
  PROMPTS: Prompt[];
  TOOLS: string[];
  isValidMcpUrl(value: unknown): boolean;
  claudeInstallUrl(mcpUrl: string, name: string): string | null;
  protectedResourceUrl(mcpUrl: string): string | null;
  configFrom(doc: unknown): Config;
  resolveAll(config: Config, integrations?: Integration[]): Integration[];
  availablePrompts(tools?: string[], prompts?: Prompt[]): Prompt[];
  validate(integrations?: Record<string, unknown>[], config?: Config): string[];
}
/** A language's words: text, lists of steps, and groups of them. */
interface Words {
  [key: string]: string | string[] | Words;
}
interface Lang {
  status: Record<string, string>;
  integrations: Record<string, { description: string; steps?: string[]; action?: string; comingSoon?: string }>;
  prompts: Record<string, string>;
}

/** Runs the page's scripts as the browser does, in a fresh context whose `window` is returned. */
function load(...files: string[]): Record<string, unknown> {
  const window: Record<string, unknown> = {};
  for (const file of files) runInNewContext(read(file), { window, URL });
  return window;
}
const registry = (): Registry => load('web/static/connect-registry.js').AkosteConnectRegistry as Registry;
const i18n = () => load('web/static/connect-i18n.js').AkosteConnectI18n as Record<'fr' | 'en', Lang & Words>;

/** A document whose meta tags are `metas`. */
const docWith = (metas: Record<string, string>) => ({
  querySelector: (selector: string) => {
    const name = /meta\[name="([^"]+)"\]/.exec(selector)?.[1] ?? '';
    return name in metas ? { getAttribute: () => metas[name] } : null;
  },
});

/** The WCAG contrast ratio of two colours written #rrggbb. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const PROD_MCP = 'https://api.akoste.exostic.com/mcp';

describe('the integration registry', () => {
  it('is sound as shipped', () => {
    expect(registry().validate()).toEqual([]);
  });

  it('points at the production MCP endpoint the deployment and the plugin name', () => {
    const r = registry();
    expect(r.CONFIG.mcpUrl).toBe(PROD_MCP);
    expect(read('deployments/k8s/production/config.env')).toContain(`MCP_RESOURCE=${PROD_MCP}`);
    expect(JSON.parse(read('plugins/akoste/mcp.json')).mcpServers.akoste.url).toBe(PROD_MCP);
  });

  it('refuses a registry with a duplicate id, a missing name, a missing resolver or an insecure URL', () => {
    const r = registry();
    const ok = { id: 'x', name: 'X', manualSetupAvailable: false, resolve: () => ({ status: 'coming_soon' }) };
    const errors = r.validate([
      ok,
      { ...ok },
      { id: 'Bad id', name: '', manualSetupAvailable: 'yes', documentationUrl: 'http://example.com' },
    ]);
    expect(errors).toEqual(
      expect.arrayContaining([
        'x: id is listed twice',
        'Bad id: id must be a slug',
        'Bad id: name is missing',
        'Bad id: resolve(config) is missing',
        'Bad id: manualSetupAvailable must be a boolean',
        'Bad id: documentationUrl must be an https URL',
      ]),
    );
  });

  it('refuses a configuration without a usable MCP endpoint or with an insecure app URL', () => {
    const r = registry();
    expect(r.validate(undefined, { mcpUrl: '' })).toContain('config: mcpUrl must be an https URL on the default port');
    expect(r.validate(undefined, { mcpUrl: PROD_MCP, chatgptAppUrl: 'javascript:alert(1)' })).toContain(
      'config: chatgptAppUrl must be https',
    );
  });

  it('accepts as an MCP endpoint only https on the default port, without credentials', () => {
    const r = registry();
    expect(r.isValidMcpUrl(PROD_MCP)).toBe(true);
    expect(r.isValidMcpUrl('https://api.example.com:443/mcp')).toBe(true);
    expect(r.isValidMcpUrl('http://api.example.com/mcp')).toBe(false);
    expect(r.isValidMcpUrl('https://api.example.com:8443/mcp')).toBe(false);
    expect(r.isValidMcpUrl('https://user:secret@api.example.com/mcp')).toBe(false);
    expect(r.isValidMcpUrl('not a url')).toBe(false);
    expect(r.isValidMcpUrl(undefined)).toBe(false);
  });
});

describe("Claude's install link", () => {
  it('is the documented custom connector link, with the endpoint percent-encoded', () => {
    expect(registry().claudeInstallUrl(PROD_MCP, 'Akoste')).toBe(
      'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Akoste' +
        '&connectorUrl=https%3A%2F%2Fapi.akoste.exostic.com%2Fmcp',
    );
  });

  it('encodes every reserved character, so the endpoint is read back exactly', () => {
    const name = 'Open & Stay+';
    const link = registry().claudeInstallUrl('https://mcp.example.com/a%20b/mcp?x=1&y=%C3%A9', name);
    const params = new URL(link ?? '').searchParams;
    expect(params.get('modal')).toBe('add-custom-connector');
    expect(params.get('connectorName')).toBe(name);
    expect(params.get('connectorUrl')).toBe('https://mcp.example.com/a%20b/mcp?x=1&y=%C3%A9');
    expect([...params.keys()]).toEqual(['modal', 'connectorName', 'connectorUrl']);
    expect(registry().claudeInstallUrl('https://mcp.example.com/mcp#fragment', name)).toBeNull();
  });

  it('is not built from an endpoint Claude cannot reach', () => {
    const r = registry();
    expect(r.claudeInstallUrl('', 'Akoste')).toBeNull();
    expect(r.claudeInstallUrl('https://api.example.com:8443/mcp', 'Akoste')).toBeNull();
  });

  it('the OAuth discovery document is the resource path the API serves', () => {
    expect(registry().protectedResourceUrl(PROD_MCP)).toBe(
      'https://api.akoste.exostic.com/.well-known/oauth-protected-resource/mcp',
    );
  });
});

describe('the status of each integration', () => {
  const byId = (list: Integration[]): Record<string, Integration> => Object.fromEntries(list.map(i => [i.id, i]));

  it('as shipped: Claude installs in one link, ChatGPT by its documented steps, Gemini is coming, MCP by hand', () => {
    const r = registry();
    const all = byId(r.resolveAll(r.CONFIG));
    expect(all.claude.status).toBe('available');
    expect(all.claude.installUrl).toBe(r.claudeInstallUrl(PROD_MCP, 'Akoste'));
    expect(all.chatgpt.status).toBe('manual_setup');
    expect(all.chatgpt.installUrl).toBeUndefined();
    expect(all.gemini.status).toBe('coming_soon');
    expect(all.gemini.installUrl).toBeUndefined();
    expect(all.gemini.manualSetupAvailable).toBe(false);
    expect(all.mcp.status).toBe('manual_setup');
  });

  it("ChatGPT becomes one click once the app's address is configured, and only for an https address", () => {
    const r = registry();
    const app = 'https://chatgpt.com/apps/akoste';
    expect(byId(r.resolveAll({ ...r.CONFIG, chatgptAppUrl: app })).chatgpt).toMatchObject({
      status: 'available',
      installUrl: app,
    });
    expect(byId(r.resolveAll({ ...r.CONFIG, chatgptAppUrl: 'javascript:alert(1)' })).chatgpt.status).toBe(
      'manual_setup',
    );
  });

  it('without an MCP endpoint, nothing pretends to install', () => {
    const r = registry();
    const all = byId(r.resolveAll({ ...r.CONFIG, mcpUrl: '' }));
    expect(all.claude.status).toBe('unavailable');
    expect(all.chatgpt.status).toBe('unavailable');
    expect(all.mcp.status).toBe('unavailable');
    expect(all.gemini.status).toBe('coming_soon');
  });

  it('a resolver that throws, answers an unknown status or an unsafe link is shown as unavailable', () => {
    const r = registry();
    const list = r.resolveAll(r.CONFIG, [
      { id: 'a', resolve: () => { throw new Error('boom'); } }, // prettier-ignore
      { id: 'b', resolve: () => ({ status: 'installed' }) },
      { id: 'c', resolve: () => ({ status: 'available', installUrl: 'http://x.example' }) },
    ]);
    expect(list.map(i => i.status)).toEqual(['unavailable', 'unavailable', 'unavailable']);
  });

  it("a page's meta tags override the endpoint and the app's address", () => {
    const r = registry();
    const config = r.configFrom(docWith({ 'akoste-mcp': 'https://staging.example.com/mcp', 'akoste-chatgpt-app': '' }));
    expect(config.mcpUrl).toBe('https://staging.example.com/mcp');
    expect(config.chatgptAppUrl).toBe('');
    expect(r.configFrom(docWith({})).mcpUrl).toBe(PROD_MCP);
    expect(r.CONFIG.mcpUrl).toBe(PROD_MCP);
  });
});

describe('the example prompts', () => {
  const catalogue = JSON.parse(read('plugins/akoste/tools.json')).tools as {
    name: string;
    _meta?: { securitySchemes?: { type: string }[] };
    securitySchemes?: { type: string }[];
  }[];
  const tool = (name: string) => catalogue.find(t => t.name === name);

  it('rely only on tools the server publishes', () => {
    const r = registry();
    for (const name of r.TOOLS) expect(tool(name)).toBeDefined();
    for (const p of r.PROMPTS) for (const name of p.tools) expect(r.TOOLS).toContain(name);
  });

  it('say they need an account exactly when one of their tools does', () => {
    const anonymous = (name: string) =>
      ((tool(name)?._meta?.securitySchemes ?? tool(name)?.securitySchemes) || []).some(s => s.type === 'noauth');
    for (const p of registry().PROMPTS) {
      expect({ id: p.id, signIn: Boolean(p.signIn) }).toEqual({ id: p.id, signIn: !p.tools.every(anonymous) });
    }
  });

  it('a prompt whose tool is not published is not shown', () => {
    const r = registry();
    const shown = r.availablePrompts(['search_accommodations']).map(p => p.id);
    expect(shown).toContain('barcelona-under-100');
    expect(shown).not.toContain('my-bookings');
    expect(shown).not.toContain('host-availability');
    expect(r.availablePrompts(undefined, [{ id: 'none', audience: 'host', tools: [] }])).toEqual([]);
  });
});

describe('the translations', () => {
  const keys = (o: Words, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v) ? keys(v as Words, `${prefix}${k}.`) : [`${prefix}${k}`],
    );

  it('French and English hold the same keys, none empty', () => {
    const { fr, en } = i18n();
    expect(keys(fr).sort()).toEqual(keys(en).sort());
    for (const lang of [fr, en])
      for (const k of keys(lang)) {
        const v = k.split('.').reduce<Words | string | string[]>((o, part) => (o as Words)[part], lang);
        expect(Array.isArray(v) ? v.length : String(v).trim().length).toBeGreaterThan(0);
      }
  });

  it('every status, integration and prompt has its words in both languages', () => {
    const r = registry();
    for (const lang of Object.values(i18n())) {
      for (const s of r.STATUSES) expect(lang.status[s]).toBeTruthy();
      for (const i of r.INTEGRATIONS) expect(lang.integrations[i.id]?.description).toBeTruthy();
      for (const p of r.PROMPTS) expect(lang.prompts[p.id]).toBeTruthy();
      for (const i of r.INTEGRATIONS.filter(x => x.manualSetupAvailable))
        expect((lang.integrations[i.id].steps ?? []).some(s => s.includes('{mcp}'))).toBe(true);
    }
  });

  it('the requested words are the ones shown', () => {
    const { en } = i18n();
    expect(en.integrations.chatgpt.action).toBe('Open in ChatGPT');
    expect(en.integrations.claude.action).toBe('Connect to Claude');
    expect(en.integrations.gemini.comingSoon).toBe('Coming soon');
    expect(en.integrations.chatgpt.description).toBe(
      'Discover and book accommodations directly in your ChatGPT conversations.',
    );
  });
});

describe('the pages', () => {
  const pages = [
    { file: 'web/static/connect/index.html', lang: 'fr', url: 'https://akoste.exostic.com/connect/' },
    { file: 'web/static/en/connect/index.html', lang: 'en', url: 'https://akoste.exostic.com/en/connect/' },
  ];

  it.each(pages)('$file says what it is to people and to crawlers', ({ file, lang, url }) => {
    const html = read(file);
    expect(html).toContain(`<html lang="${lang}">`);
    expect(html).toMatch(/<title>Akoste Connect — .+<\/title>/);
    expect(html).toMatch(/<meta name="description" content=".{50,}" \/>/);
    expect(html).toContain(`<link rel="canonical" href="${url}" />`);
    for (const hreflang of ['fr', 'en', 'x-default']) expect(html).toContain(`hreflang="${hreflang}"`);
    for (const og of ['og:title', 'og:description', 'og:url', 'og:image', 'og:locale'])
      expect(html).toContain(`property="${og}"`);
    expect(html).toContain(`<meta property="og:url" content="${url}" />`);
    expect(html).toMatch(/<h1>/);
    for (const id of ['integrations', 'prompt-groups', 'connect-announcer', 'main'])
      expect(html).toContain(`id="${id}"`);
  });

  it.each(pages)(
    '$file loads scripts and styles that exist, and nothing from a third party but the fonts',
    ({ file }) => {
      const html = read(file);
      const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map(m => m[1]);
      for (const ref of refs.filter(r => !/^(https?:|mailto:)/.test(r))) {
        const target = resolve(dirname(join(ROOT, file)), ref.replace(/\?.*$/, ''));
        expect({ ref, exists: existsSync(target) }).toEqual({ ref, exists: true });
      }
      const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
      expect(scripts.map(s => s.replace(/^(\.\.\/)+/, ''))).toEqual([
        'nav.js',
        'connect-registry.js',
        'connect-i18n.js',
      ]);
    },
  );

  it('carry no secret: no token, key or client secret in the files the page serves', () => {
    for (const file of ['web/static/connect-registry.js', 'web/static/connect-i18n.js', ...pages.map(p => p.file)])
      expect(read(file)).not.toMatch(
        /(client_secret|access_token|refresh_token|api[_-]?key)\s*[:=]|bearer\s+[a-z0-9._-]{12,}|eyJ[a-z0-9_-]{12,}|sk-[a-z0-9]{12,}/i,
      );
  });

  it.each([
    ['web/static/index.html', 'Connecter votre IA →'],
    ['web/static/en/index.html', 'Connect your AI →'],
  ])('%s leads hosts to their assistant from its hero, and to /connect from its assistant section', (file, link) => {
    const html = read(file);
    const start = html.indexOf('<section class="hero');
    const hero = html.slice(start, html.indexOf('</section>', start));
    expect(hero).toContain('<a class="announce" href="assistant/hosts/">');
    const at = html.indexOf('<section id="assistant"');
    const assistant = html.slice(at, html.indexOf('</section>', at));
    expect(assistant).toContain(`<a class="link" href="connect/">${link}</a>`);
  });

  it("the badge's colours meet AA on the home's own tokens, in both schemes", () => {
    const css = read('web/static/home.css');
    const tokens = (re: RegExp) =>
      Object.fromEntries(
        [...(re.exec(css)?.[1] ?? '').matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map(x => [x[1], x[2]]),
      );
    const light = tokens(/^:root \{([^}]*)\}/m);
    const dark = { ...light, ...tokens(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/) };
    for (const palette of [light, dark]) {
      expect(contrast(palette['teal-ink'], palette['teal-soft'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette['on-teal'], palette['teal'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette['teal'], palette['bg'])).toBeGreaterThanOrEqual(3);
    }
  });

  it('the home pages lead to them, and the sitemap lists them', () => {
    expect(read('web/static/index.html')).toContain('href="connect/"');
    expect(read('web/static/en/index.html')).toContain('href="connect/"');
    const sitemap = read('web/static/sitemap.xml');
    for (const { url } of pages) expect(sitemap).toContain(`<loc>${url}</loc>`);
    expect(existsSync(join(SITE, 'connect/index.html'))).toBe(true);
  });
});

describe('the colours (WCAG 2.2 AA)', () => {
  const css = read('web/static/connect.css');
  const block = (re: RegExp) => {
    const m = re.exec(css);
    if (!m) throw new Error(`no block ${re}`);
    return Object.fromEntries([...m[1].matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map(x => [x[1], x[2]]));
  };
  const light = block(/^:root \{([^}]*)\}/m);
  const dark = { ...light, ...block(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/) };
  const forced = { ...light, ...block(/:root\[data-theme='dark'\] \{([^}]*)\}/) };

  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };

  /** Text on its background: 4.5:1. */
  const TEXT: [string, string][] = [
    ['ink', 'bg'],
    ['ink', 'surface'],
    ['ink-2', 'bg'],
    ['ink-2', 'surface'],
    ['teal', 'surface'],
    ['teal', 'bg'],
    ['on-teal', 'teal-strong'],
    ['ok-ink', 'ok-bg'],
    ['manual-ink', 'manual-bg'],
    ['soon-ink', 'soon-bg'],
    ['err-ink', 'err-bg'],
    ['ink', 'code-bg'],
  ];
  /** Boundaries a person needs to see (a card, a button, a field, a focus ring): 3:1. */
  const UI: [string, string][] = [
    ['line', 'surface'],
    ['line', 'bg'],
    ['focus', 'surface'],
    ['focus', 'bg'],
    ['teal-strong', 'surface'],
    ['teal-strong', 'bg'],
  ];

  it.each([
    ['light', light],
    ['dark', dark],
    ['dark (forced)', forced],
  ] as [string, Record<string, string>][])('%s scheme', (_scheme, palette) => {
    for (const [fg, bg] of TEXT)
      expect({ pair: `${fg} on ${bg}`, ok: ratio(palette[fg], palette[bg]) >= 4.5 }).toEqual({
        pair: `${fg} on ${bg}`,
        ok: true,
      });
    for (const [fg, bg] of UI)
      expect({ pair: `${fg} against ${bg}`, ok: ratio(palette[fg], palette[bg]) >= 3 }).toEqual({
        pair: `${fg} against ${bg}`,
        ok: true,
      });
  });

  it('the forced dark theme is the dark scheme', () => {
    expect(forced).toEqual(dark);
  });
});
