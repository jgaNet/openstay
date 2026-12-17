#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { Exposure, loadExposures, validateExposures } from './exposure';
import { Operation, operations } from './operations';
import { INSTRUCTIONS, toolOf } from './AkosteMcpServer';
import { GUIDE_TOOL } from './guide';
import { COMPOSED_TOOLS } from './composed';
import { JOURNAL_TOOL } from './AssistantJournal';

/**
 * The published contract (ADR 114): what a plugin directory reads of the server at its scan and stores as the plugin's
 * definition — the server's instructions and every tool with its schemas, annotations and `_meta` — written as a file
 * of the package, `plugins/akoste/tools.json`, from the fragments and the table, without an application. A change to
 * it in a pull request is a change to what the directory holds: a tool held until it passes again, a tool gone at once.
 * `plugin.spec.ts` holds the file equal to the catalogue; `yarn plugin:catalogue --write` rewrites it.
 */
export const CATALOGUE_PATH = join('plugins', 'akoste', 'tools.json');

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
    // Every operation's tool, then the guide, which the transport answers itself (ADR 170).
    tools: [
      ...exposures.map(exposure => toolOf(exposure, byName.get(exposure.operation)!)),
      GUIDE_TOOL,
      ...COMPOSED_TOOLS.map(each => each.tool),
      JOURNAL_TOOL,
    ],
  };
}

/**
 * What OpenAI's scan refuses in a tool's files (`openai/fileParams`, ADR 134): each field it names is a top-level input, one file or
 * an array of files, and a file declares `download_url`, `file_id`, `mime_type` and `file_name`, requires the first two and no
 * other. A tool its scan refuses is not served to ChatGPT in its new form. Answers what is wrong, nothing when the tool is sound.
 */
export function fileParamProblems(tool: Tool): string[] {
  const fields = (tool._meta?.['openai/fileParams'] as string[] | undefined) ?? [];
  type Schema = Record<string, unknown> & { $ref?: string };
  const defs = ((tool.inputSchema as Record<string, unknown>).$defs ?? {}) as Record<string, Schema>;
  const resolve = (schema: Schema | undefined): Schema | undefined =>
    schema?.$ref ? defs[schema.$ref.replace('#/$defs/', '')] : schema;
  return fields.flatMap(field => {
    const declared = resolve((tool.inputSchema.properties as Record<string, Schema> | undefined)?.[field]);
    if (!declared) return [`${tool.name}: ${field} is not a top-level input`];
    const file = declared.type === 'array' ? resolve(declared.items as Schema) : declared;
    const properties = Object.keys((file?.properties as object | undefined) ?? {}).sort();
    const required = [...((file?.required as string[] | undefined) ?? [])].sort();
    const problems: string[] = [];
    if (file?.type !== 'object') problems.push(`${tool.name}: ${field} is not a file or an array of files`);
    for (const name of ['download_url', 'file_id', 'file_name', 'mime_type'])
      if (!properties.includes(name)) problems.push(`${tool.name}: ${field} does not declare ${name}`);
    if (required.join(',') !== 'download_url,file_id')
      problems.push(
        `${tool.name}: ${field} must require download_url and file_id and nothing else (it requires ${required.join(', ') || 'nothing'})`,
      );
    return problems;
  });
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
