#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { CATALOGUE_PATH, fileParamProblems, type PublishedContract } from './catalogue';

/**
 * What a deployed server publishes, read as ChatGPT reads it when a connection is created or refreshed (ADR 134): `initialize`, then
 * `tools/list`, anonymous, over Streamable HTTP. Compared with the published contract of this tree (`plugins/openstay/tools.json`):
 * a tool the server lacks or has more of, a tool whose definition differs, and a file OpenAI's scan would refuse. It proves what the
 * server says, after a deployment; what ChatGPT shows depends on its own copy, refreshed from ChatGPT (README of the package).
 *
 * `yarn plugin:discover https://api.portouvert.exostic.com/mcp` — exit 0 when the server publishes this contract, 1 otherwise.
 */
async function rpc(url: string, method: string, params: unknown, id: number): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  if (!response.ok) throw new Error(`${method}: the server answered ${response.status}`);
  const text = await response.text();
  // A server may answer as an event stream: the message is the data of its event.
  const body = text.startsWith('{') ? text : (text.split('\n').find(line => line.startsWith('data:')) ?? '').slice(5);
  const message = JSON.parse(body) as { result?: Record<string, unknown>; error?: { message: string } };
  if (!message.result) throw new Error(`${method}: ${message.error?.message ?? 'no result'}`);
  return message.result;
}

/**
 * A value written with its keys in order, at every depth: two definitions are the same when these are equal. The members of a
 * schema's `type` and `required` lists are a set, which a server may write in another order.
 */
const UNORDERED = new Set(['type', 'required']);
const comparable = (value: unknown, key = ''): string =>
  Array.isArray(value)
    ? `[${(UNORDERED.has(key) ? [...value].sort() : value).map(each => comparable(each)).join(',')}]`
    : value && typeof value === 'object'
      ? `{${Object.keys(value)
          .sort()
          .map(each => `${JSON.stringify(each)}:${comparable((value as Record<string, unknown>)[each], each)}`)
          .join(',')}}`
      : JSON.stringify(value);

async function main(url: string): Promise<number> {
  const server = await rpc(
    url,
    'initialize',
    { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'openstay-discover', version: '1' } },
    1,
  );
  const live = ((await rpc(url, 'tools/list', {}, 2)).tools as Tool[]) ?? [];
  const contract = JSON.parse(readFileSync(join(process.cwd(), CATALOGUE_PATH), 'utf8')) as PublishedContract;
  const byName = new Map(live.map(tool => [tool.name, tool]));
  const expected = new Map(contract.tools.map(tool => [tool.name, tool]));

  const missing = contract.tools.filter(tool => !byName.has(tool.name)).map(tool => tool.name);
  const extra = live.filter(tool => !expected.has(tool.name)).map(tool => tool.name);
  const changed = contract.tools
    .filter(tool => byName.has(tool.name) && comparable(byName.get(tool.name)!) !== comparable(tool))
    .map(tool => tool.name);
  const files = live.filter(tool => tool._meta?.['openai/fileParams']);
  const refused = files.flatMap(fileParamProblems);

  const info = server.serverInfo as { name?: string; version?: string } | undefined;
  const out = [
    `${url}: ${info?.name ?? '?'} ${info?.version ?? ''}, ${live.length} tools (this tree: ${contract.tools.length})`,
    `files (openai/fileParams): ${files.map(tool => `${tool.name} [${(tool._meta!['openai/fileParams'] as string[]).join(', ')}]`).join('; ') || 'none'}`,
    ...(missing.length ? [`not published yet: ${missing.join(', ')}`] : []),
    ...(extra.length ? [`published, not in this tree: ${extra.join(', ')}`] : []),
    ...(changed.length ? [`published in another form: ${changed.join(', ')}`] : []),
    ...refused.map(problem => `OpenAI's scan would refuse: ${problem}`),
  ];
  const sound = !missing.length && !extra.length && !changed.length && !refused.length;
  out.push(sound ? 'the server publishes this contract' : 'the server does not publish this contract');
  process.stdout.write(`${out.join('\n')}\n`);
  return sound ? 0 : 1;
}

const url = process.argv[2];
if (!url) {
  process.stderr.write('usage: yarn plugin:discover <https://host/mcp>\n');
  process.exit(2);
}
main(url).then(
  code => process.exit(code),
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  },
);
