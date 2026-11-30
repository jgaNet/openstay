#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { Exposure, loadExposures, validateExposures } from './exposure';
import { Operation, operations } from './operations';
import { INSTRUCTIONS, toolOf } from './OpenStayMcpServer';

/**
 * The published contract (ADR 110): what a plugin directory reads of the server at its scan and stores as the plugin's
 * definition — the server's instructions and every tool with its schemas, annotations and `_meta` — written as a file
 * of the package, `plugins/openstay/tools.json`, from the fragments and the table, without an application. A change to
 * it in a pull request is a change to what the directory holds: a tool held until it passes again, a tool gone at once.
 * `plugin.spec.ts` holds the file equal to the catalogue; `yarn plugin:catalogue --write` rewrites it.
 */
export const CATALOGUE_PATH = join('plugins', 'openstay', 'tools.json');

export interface PublishedContract {
  instructions: string;
  tools: Tool[];
}

export function publishedContract(exposures: Exposure[], table: Operation[]): PublishedContract {
  const problems = validateExposures(exposures, table);
  if (problems.length)
    throw new Error(`The exposure fragments contradict the transport's table:\n${problems.join('\n')}`);
  const byName = new Map(table.map(operation => [operation.name, operation]));
  return {
    instructions: INSTRUCTIONS,
    tools: exposures.map(exposure => toolOf(exposure, byName.get(exposure.operation)!)),
  };
}

export function renderContract(contract: PublishedContract): string {
  return `${JSON.stringify(contract, null, 2)}\n`;
}

/** `tsx src/Bootstrap/Mcp/catalogue.ts [--write]`: writes the file, or says whether it is the catalogue (exit 1 when not). */
if (process.argv[1]?.endsWith('catalogue.ts') || process.argv[1]?.endsWith('catalogue.js')) {
  const root = process.cwd();
  const rendered = renderContract(publishedContract(loadExposures(root), operations));
  const path = join(root, CATALOGUE_PATH);
  if (process.argv.includes('--write')) {
    writeFileSync(path, rendered);
    process.stdout.write(`${CATALOGUE_PATH}: written, ${JSON.parse(rendered).tools.length} tools\n`);
  } else {
    let current: string | undefined;
    try {
      current = readFileSync(path, 'utf8');
    } catch {
      current = undefined;
    }
    if (current === rendered) process.stdout.write(`${CATALOGUE_PATH}: is the catalogue\n`);
    else {
      process.stderr.write(
        `${CATALOGUE_PATH}: is not the catalogue; run yarn plugin:catalogue --write and commit the change\n`,
      );
      process.exit(1);
    }
  }
}
