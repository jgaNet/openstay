import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DELEGATION_SCOPES } from '@Contexts/Accounts/Domain/AgentAccess/Scopes';

import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import {
  CATALOGUE_PATH,
  fileParamProblems,
  publishedContract,
  renderContract,
  type PublishedContract,
} from './catalogue';
import { loadExposures } from './exposure';
import { operations } from './operations';

/**
 * The plugin package under `plugins/akoste` is held to the catalogue (ADR 114): a skill or a review case names tools
 * that exist, the manifest fits the directory's limits, the MCP configuration asks at the link for the scopes ADR 113
 * decided, the skills are provider-neutral and carry no secret. What only the directory can check (the URLs resolve, the
 * identity is verified) is the README's list.
 */
const root = join(process.cwd(), 'plugins', 'akoste');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const json = (path: string) => JSON.parse(read(path)) as Record<string, unknown>;
const exposures = loadExposures(process.cwd());
const tools = new Set(exposures.map(exposure => exposure.mcp.name));

describe('the plugin package', () => {
  const manifest = json('plugin.json');
  const openai = (manifest.extensions as { 'com.openai': Record<string, unknown> })['com.openai'];
  const ui = openai.interface as Record<string, unknown>;
  const review = openai.review as {
    test_cases: { positive: Record<string, string>[]; negative: Record<string, string>[] };
  };
  const skills = readdirSync(join(root, 'skills')).sort();

  it('is a portable package: a manifest, the MCP configuration, the skills and the icons it names', () => {
    expect(manifest.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    expect(manifest.name).toBe('akoste');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(skills).toEqual([
      'book-a-stay',
      'book-a-venue',
      'book-hotel-rooms',
      'find-a-stay',
      'free-stay',
      'get-started',
      'host-bookings',
      'host-money',
      'host-pricing',
      'hotels-and-channels',
      'list-a-home',
      'moderation',
      'passport',
      'talk-to-the-host',
      'the-stay',
      'trip-guide',
    ]);
    expect(openai.onboardingSkill).toBe('./skills/get-started/SKILL.md');
    for (const path of [openai.onboardingSkill, ui.composerIcon, ui.logo] as string[]) {
      expect(path).toMatch(/^\.\//);
      expect(existsSync(join(root, path))).toBe(true);
    }
    for (const icon of [ui.composerIcon, ui.logo] as string[]) {
      expect(read(icon)).toMatch(/viewBox="0 0 (\d+) \1"/);
    }
  });

  it('fits the directory’s limits on the listing', () => {
    expect((ui.displayName as string).length).toBeLessThanOrEqual(30);
    expect((ui.shortDescription as string).length).toBeLessThanOrEqual(30);
    expect((ui.longDescription as string).length).toBeLessThanOrEqual(4000);
    expect((ui.developerName as string).length).toBeLessThanOrEqual(80);
    expect((ui.capabilities as string[]).length).toBeLessThanOrEqual(20);
    for (const capability of ui.capabilities as string[]) expect(capability.length).toBeLessThanOrEqual(120);
    expect((ui.defaultPrompt as string[]).length).toBeLessThanOrEqual(3);
    for (const prompt of ui.defaultPrompt as string[]) expect(prompt.length).toBeLessThanOrEqual(128);
    expect((manifest.keywords as string[]).length).toBeLessThanOrEqual(25);
    for (const url of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
      expect(ui[url]).toMatch(/^https:\/\/[^@]+$/);
    }
    expect(ui.brandColor).toMatch(/^#[0-9A-F]{6}$/i);
    const translations = (
      openai.publication as { translations: Record<string, { subtitle: string; description: string }> }
    ).translations;
    for (const { subtitle, description } of Object.values(translations)) {
      expect(subtitle.length).toBeLessThanOrEqual(30);
      expect(description.length).toBeLessThanOrEqual(4000);
    }
  });

  it('carries five positive review cases naming tools of the catalogue, and three negative ones', () => {
    expect(review.test_cases.positive).toHaveLength(5);
    expect(review.test_cases.negative).toHaveLength(3);
    for (const testCase of review.test_cases.positive) {
      expect(testCase.description.length).toBeLessThanOrEqual(4000);
      expect(testCase.prompt).toBeTruthy();
      expect(testCase.expected_behavior).toBeTruthy();
      for (const tool of testCase.tools_triggered.split(',').map(name => name.trim())) {
        expect(tools).toContain(tool);
      }
    }
    for (const testCase of review.test_cases.negative) {
      expect(testCase.description).toBeTruthy();
      expect(testCase.prompt).toBeTruthy();
    }
    expect(openai.review).toMatchObject({ commerce: true, commerce_description: expect.stringMatching(/approval/) });
  });

  it('points at the MCP endpoint over Streamable HTTP, mixed access, CIMD, and asks at the link for the reads and the asking (ADR 113)', () => {
    const servers = json('mcp.json').mcpServers as Record<string, Record<string, unknown>>;
    expect(Object.keys(servers)).toEqual(['akoste']);
    const server = servers.akoste;
    expect(server.type).toBe('streamable-http');
    expect(server.url).toMatch(/^https:\/\/[^@]+\/mcp$/);
    expect(server.headers).toBeUndefined();
    const auth = (server.extensions as { 'com.openai': { auth: Record<string, unknown> } })['com.openai'].auth;
    expect(auth.type).toBe('mixed');
    expect(auth.client).toEqual({ mode: 'cimd' });
    expect(auth.clientSecret).toBeUndefined();
    // Every read but the administrators' (ADR 117), which only an administrator asks for.
    const reads = DELEGATION_SCOPES.filter(scope => scope.endsWith(':read') && !scope.startsWith('moderation:'));
    expect([...(auth.defaultScopes as string[])].sort()).toEqual([...reads].sort());
  });

  it('is an Antigravity plugin too: the same server in mcp_config.json, over Streamable HTTP, with no credential', () => {
    const openai = (json('mcp.json').mcpServers as Record<string, { url: string }>).akoste;
    const servers = json('mcp_config.json').mcpServers as Record<string, Record<string, unknown>>;
    expect(Object.keys(servers)).toEqual(['akoste']);
    // Antigravity reads `serverUrl` (Streamable HTTP); `httpUrl` and `sseUrl` are Gemini CLI's and are refused.
    expect(servers.akoste).toEqual({ serverUrl: openai.url });
    // The fields of Antigravity's manifest schema (additionalProperties: false) are the only ones plugin.json carries.
    const known = [
      '$schema',
      'name',
      'displayName',
      'description',
      'version',
      'disabled',
      'logo',
      'suggestedPrompts',
      'skills',
      'author',
      'homepage',
      'repository',
      'license',
      'keywords',
      'extensions',
    ];
    for (const field of Object.keys(manifest)) expect(known).toContain(field);
    expect(manifest.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('has skills with a name and a description, naming tools of the catalogue only, provider-neutral, with no secret', () => {
    for (const skill of skills) {
      const text = read(join('skills', skill, 'SKILL.md'));
      const header = text.match(/^---\nname: (\S+)\ndescription: (.+)\n---\n/);
      expect(header).not.toBeNull();
      expect(header![1]).toBe(skill);
      expect(header![2].length).toBeGreaterThan(40);
      // A snake_case word in backticks is a tool's name, and the catalogue has it.
      for (const [, name] of text.matchAll(/`([a-z]+(?:_[a-z0-9]+)+)`/g)) {
        expect(tools).toContain(name);
      }
      expect(text).not.toMatch(/Claude|ChatGPT|Codex|OpenAI|Gemini|Antigravity/);
      expect(text).not.toMatch(/sk-[A-Za-z0-9]{10,}|Bearer [A-Za-z0-9._-]{20,}|password: ?\S/i);
      // An engaging tool is named with the approval that runs it.
      for (const exposure of exposures) {
        if (exposure.mcp.approval === 'required' && text.includes(`\`${exposure.mcp.name}\``)) {
          expect(text).toContain('`request_approval`');
        }
      }
    }
  });

  it('carries the published contract as a file, equal to the catalogue the server serves (yarn plugin:catalogue --write)', () => {
    const file = readFileSync(join(process.cwd(), CATALOGUE_PATH), 'utf8');
    expect(file).toBe(renderContract(publishedContract(exposures, operations)));
    const contract = JSON.parse(file) as {
      instructions: string;
      tools: { name: string; _meta: Record<string, unknown> }[];
    };
    // Every operation's tool, then the guide and the composed tools the transport answers itself (ADR 170, ADR 171).
    expect(contract.tools.map(tool => tool.name)).toEqual([
      ...exposures.map(exposure => exposure.mcp.name),
      'get_akoste_guide',
      'show_my_todo',
      'search_places',
      'search_flexible_dates',
      'show_comparison',
      'get_pricing_advice',
      'plan_trip',
      'what_to_do_now',
      'show_things_to_do_today',
      'get_assistant_journal',
    ]);
    expect(contract.instructions.length).toBeGreaterThan(0);
    for (const tool of contract.tools) expect(tool._meta.securitySchemes).toBeDefined();
  });

  it('declares every file a tool takes as OpenAI’s scan requires: a top-level field, one file or an array of them, the four properties, download_url and file_id required and nothing else', () => {
    const contract = JSON.parse(readFileSync(join(process.cwd(), CATALOGUE_PATH), 'utf8')) as PublishedContract;
    const files = contract.tools.filter(tool => tool._meta?.['openai/fileParams']);
    expect(files.map(tool => tool.name).sort()).toEqual([
      'add_listing_photo',
      'set_passport_photo',
      'upload_listing_photos',
    ]);
    expect(files.flatMap(fileParamProblems)).toEqual([]);
    // The rule refuses what the scan refuses: the file of add_listing_photo as ADR 130 first declared it, requiring nothing.
    const loose = JSON.parse(JSON.stringify(files.find(tool => tool.name === 'add_listing_photo'))) as Tool;
    delete (loose.inputSchema.$defs as { OpenAIFile: { required?: string[] } }).OpenAIFile.required;
    expect(fileParamProblems(loose)).toEqual([
      'add_listing_photo: file must require download_url and file_id and nothing else (it requires nothing)',
    ]);
  });

  it('is listed in the repository’s local marketplace, for a desktop test', () => {
    const marketplace = JSON.parse(
      readFileSync(join(process.cwd(), '.agents', 'plugins', 'marketplace.json'), 'utf8'),
    ) as {
      plugins: { name: string; source: { path: string }; policy: Record<string, string>; category: string }[];
    };
    expect(marketplace.plugins).toEqual([
      expect.objectContaining({
        name: 'akoste',
        source: { source: 'local', path: './plugins/akoste' },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: ui.category,
      }),
    ]);
  });
});

describe('the length of what a model rereads at each call (ADR 213)', () => {
  const tools = publishedContract(exposures, operations).tools as Tool[];

  it('keeps every tool description within 500 characters', () => {
    expect(tools.filter(tool => (tool.description ?? '').length > 500).map(tool => tool.name)).toEqual([]);
  });

  it('keeps every description in an input schema within 120 characters', () => {
    const long: string[] = [];
    const visit = (schema: unknown, at: string) => {
      if (!schema || typeof schema !== 'object') return;
      const node = schema as { description?: string; properties?: Record<string, unknown>; items?: unknown };
      if ((node.description ?? '').length > 120) long.push(at);
      for (const [key, value] of Object.entries(node.properties ?? {})) visit(value, `${at}.${key}`);
      visit(node.items, `${at}[]`);
    };
    for (const tool of tools) visit(tool.inputSchema, tool.name);
    expect(long).toEqual([]);
  });
});
