import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { load } from 'js-yaml';

import { isDelegationScope } from '@Contexts/Accounts/Domain/AgentAccess/Scopes';

import { viewNamed } from './apps';

/**
 * The exposure of an operation on the MCP channel (ADR 101): what the code cannot say about a tool — its public
 * name and description, whether it only reads, its risk level, whether it needs an approval (ADR 100), the caller
 * and the scopes it requires, whether it is idempotent — declared once per operation in `exposure/<name>.yaml`,
 * keyed by the operation's name in the inventory. An operation without a fragment is not a tool.
 *
 * `validateExposures()` holds the declared to the derived: every fragment names an operation the transport's table
 * knows; a tool name is used once; `read_only` is true of a query and false of a command; a command is at least L2;
 * L3 and L4 need an approval, and an approval is required of a command that takes one; the caller and the scopes agree; every scope is one Akoste publishes, a personal read (L1)
 * names only `:read` scopes, or none when it reads the person's own approvals (ADR 119), and a write (L2 and above) names a `:write` one (ADR 104); the profile is one personal read of the
 * account (ADR 113). The transport refuses to start on a problem, and `exposure.spec.ts` holds the fragments of this repository.
 */

export type RiskLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'L4';
export type Caller = 'anyone' | 'signed-in';

export interface Exposure {
  operation: string;
  context: string;
  mcp: {
    name: string;
    description: string;
    read_only: boolean;
    risk: RiskLevel;
    approval: 'none' | 'required';
    /** True of the one read of the signed-in account (ADR 113): a client that links several accounts tells them apart by it. */
    profile: boolean;
    /**
     * The arguments a client may fill with a file the person sent in the conversation (ADR 130): ChatGPT gives each as an object with a
     * temporary download address (`openai/fileParams`). None by default.
     */
    file_params: string[];
    /**
     * True of a tool that reaches an outside system the caller names (feature import-listing-photos: the files it is given are read
     * from their provider's addresses), published as `openWorldHint`. False by default.
     */
    open_world: boolean;
    /**
     * The view the host renders the tool's answer in, where it renders views (MCP Apps, ADR 135): a name of `VIEWS`. None by default:
     * the tool then answers as every tool does, and a host that renders no view reads the same answer either way.
     */
    ui?: string;
  };
  /**
   * `scopes_of`, when set, names the argument that names the operation this one serves (ADR 116): the token is then held to the
   * scopes of that operation's fragment, one that runs on an approval, and `scopes` lists every scope that may be (their union).
   */
  security: { caller: Caller; scopes: string[]; scopes_of?: string };
  execution: { idempotent: boolean };
}

/** What the transport derives about an operation, against which a fragment is held. */
export interface ExposedOperation {
  name: string;
  kind: 'query' | 'command';
  context: string;
  /** True when the command's handler says anyone may ask for it (`CommandHandler.anonymous`); queries say it by their route. */
  anonymous: boolean;
  /** True when the command takes an idempotency key; a query is idempotent by nature. */
  idempotent: boolean;
  /** True when the command takes the person's approval (`approvalId`, ADR 100); only such an operation may be exposed at L3 or L4. */
  approvable?: boolean;
}

export const EXPOSURE_DIR = 'exposure';
const RISKS: RiskLevel[] = ['L0', 'L1', 'L2', 'L3', 'L4'];
const TOOL_NAME = /^[a-z][a-z0-9_]{2,63}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parses one fragment; a malformed one is a thrown error naming the file and the field, since nothing can run on it. */
export function parseExposure(text: string, source: string): Exposure {
  const raw = load(text);
  if (!isObject(raw)) throw new Error(`${source}: a fragment is a YAML mapping`);
  const mcp = raw.mcp;
  const security = raw.security;
  const execution = raw.execution;
  if (typeof raw.operation !== 'string' || !raw.operation)
    throw new Error(`${source}: "operation" names the operation`);
  if (typeof raw.context !== 'string' || !raw.context) throw new Error(`${source}: "context" names its context`);
  if (!isObject(mcp)) throw new Error(`${source}: "mcp" is the channel's block`);
  if (typeof mcp.name !== 'string' || !TOOL_NAME.test(mcp.name))
    throw new Error(`${source}: "mcp.name" is a tool name, lower snake case, 3 to 64 characters`);
  if (typeof mcp.description !== 'string' || !mcp.description.trim())
    throw new Error(`${source}: "mcp.description" says what the tool does`);
  if (typeof mcp.read_only !== 'boolean') throw new Error(`${source}: "mcp.read_only" is true or false`);
  if (!RISKS.includes(mcp.risk as RiskLevel)) throw new Error(`${source}: "mcp.risk" is one of ${RISKS.join(', ')}`);
  if (mcp.approval !== 'none' && mcp.approval !== 'required')
    throw new Error(`${source}: "mcp.approval" is none or required`);
  if (mcp.profile !== undefined && typeof mcp.profile !== 'boolean')
    throw new Error(`${source}: "mcp.profile" is true or false`);
  if (
    mcp.file_params !== undefined &&
    (!Array.isArray(mcp.file_params) || mcp.file_params.some(name => typeof name !== 'string' || !name))
  )
    throw new Error(`${source}: "mcp.file_params" is a list of argument names`);
  if (mcp.open_world !== undefined && typeof mcp.open_world !== 'boolean')
    throw new Error(`${source}: "mcp.open_world" is true or false`);
  if (mcp.ui !== undefined && (typeof mcp.ui !== 'string' || !mcp.ui))
    throw new Error(`${source}: "mcp.ui" names a view`);
  if (!isObject(security) || (security.caller !== 'anyone' && security.caller !== 'signed-in'))
    throw new Error(`${source}: "security.caller" is anyone or signed-in`);
  if (!Array.isArray(security.scopes) || security.scopes.some(scope => typeof scope !== 'string'))
    throw new Error(`${source}: "security.scopes" is a list of scope names`);
  if (security.scopes_of !== undefined && (typeof security.scopes_of !== 'string' || !security.scopes_of))
    throw new Error(`${source}: "security.scopes_of" names the argument that names the operation served`);
  if (!isObject(execution) || typeof execution.idempotent !== 'boolean')
    throw new Error(`${source}: "execution.idempotent" is true or false`);
  return {
    operation: raw.operation,
    context: raw.context,
    mcp: {
      name: mcp.name,
      description: mcp.description.trim(),
      read_only: mcp.read_only,
      risk: mcp.risk as RiskLevel,
      approval: mcp.approval,
      profile: mcp.profile === true,
      file_params: Array.isArray(mcp.file_params) ? [...(mcp.file_params as string[])] : [],
      open_world: mcp.open_world === true,
      ...(typeof mcp.ui === 'string' ? { ui: mcp.ui } : {}),
    },
    security: {
      caller: security.caller,
      scopes: [...(security.scopes as string[])],
      ...(typeof security.scopes_of === 'string' ? { scopes_of: security.scopes_of } : {}),
    },
    execution: { idempotent: execution.idempotent },
  };
}

/**
 * Every fragment of `<root>/exposure`, in the order of their file names, so that the catalogue is the same at every start. A folder
 * beside them is not read: `dir` names one, for the tools offered behind a switch (ADR 196).
 */
export function loadExposures(root: string, dir: string = EXPOSURE_DIR): Exposure[] {
  const directory = join(root, dir);
  return readdirSync(directory)
    .filter(name => name.endsWith('.yaml'))
    .sort()
    .map(name => parseExposure(readFileSync(join(directory, name), 'utf8'), `${dir}/${name}`));
}

/** Where the fragments and the transport's table disagree, one line each; an empty list is a catalogue that may be served. */
export function validateExposures(exposures: Exposure[], operations: ExposedOperation[]): string[] {
  const problems: string[] = [];
  const known = new Map(operations.map(operation => [operation.name, operation]));
  const names = new Map<string, string>();
  const profiles = exposures.filter(exposure => exposure.mcp.profile).map(exposure => exposure.mcp.name);
  if (profiles.length > 1) problems.push(`the profile is one tool, not ${profiles.length} (${profiles.join(', ')})`);
  for (const exposure of exposures) {
    const where = `exposure of ${exposure.operation} (${exposure.mcp.name})`;
    const operation = known.get(exposure.operation);
    if (!operation) {
      problems.push(
        `${where}: no operation of that name is in the transport's table; a tool is an operation of the inventory`,
      );
      continue;
    }
    const twice = names.get(exposure.mcp.name);
    if (twice) problems.push(`${where}: the tool name is already used by ${twice}`);
    names.set(exposure.mcp.name, exposure.operation);
    if (operation.context !== exposure.context)
      problems.push(`${where}: the operation is ${operation.context}'s, not ${exposure.context}'s`);
    if (exposure.mcp.read_only !== (operation.kind === 'query'))
      problems.push(`${where}: read_only is ${operation.kind === 'query' ? 'true of a query' : 'false of a command'}`);
    if (operation.kind === 'command' && (exposure.mcp.risk === 'L0' || exposure.mcp.risk === 'L1'))
      problems.push(`${where}: a command changes the state, so its risk is L2 at least`);
    if ((exposure.mcp.risk === 'L3' || exposure.mcp.risk === 'L4') && exposure.mcp.approval !== 'required')
      problems.push(`${where}: an operation at ${exposure.mcp.risk} runs on an approval (ADR 100)`);
    if (exposure.mcp.approval === 'required' && !operation.approvable)
      problems.push(`${where}: the command takes no approval, so none can be required of it (ADR 100)`);
    if (exposure.mcp.risk !== 'L0' && exposure.security.caller !== 'signed-in')
      problems.push(`${where}: only a public read (L0) is open to anyone`);
    if (exposure.security.caller === 'anyone' && exposure.security.scopes.length)
      problems.push(`${where}: an operation anyone may call requires no scope`);
    // A personal read may name no scope when what it reads is the person's own asking, as an approval is (ADR 119).
    if (exposure.security.caller === 'signed-in' && !exposure.security.scopes.length && exposure.mcp.risk !== 'L1')
      problems.push(`${where}: an operation of a signed-in caller names the scope an agent needs for it`);
    if (operation.kind === 'command' && operation.anonymous && exposure.security.caller !== 'anyone')
      problems.push(`${where}: the handler says anyone may ask for it; the fragment says otherwise`);
    if (operation.kind === 'command' && !operation.anonymous && exposure.security.caller !== 'signed-in')
      problems.push(`${where}: the handler needs a signed-in caller; the fragment says anyone`);
    if (exposure.mcp.ui !== undefined && !viewNamed(exposure.mcp.ui))
      problems.push(`${where}: ${exposure.mcp.ui} is not a view of the server (ADR 135)`);
    // A view renders an answer: a read, for now; a view over a command would show what the person has not approved yet (ADR 135).
    if (exposure.mcp.ui !== undefined && operation.kind !== 'query')
      problems.push(`${where}: a view renders a read, and this operation is a command (ADR 135)`);
    if (exposure.execution.idempotent && !operation.idempotent)
      problems.push(`${where}: the command takes no idempotency key, so it is not idempotent`);
    for (const scope of exposure.security.scopes)
      if (!isDelegationScope(scope)) problems.push(`${where}: ${scope} is not a scope Akoste publishes (ADR 104)`);
    if (exposure.mcp.risk === 'L1' && exposure.security.scopes.some(scope => !scope.endsWith(':read')))
      problems.push(`${where}: a personal read (L1) needs a :read scope and no other`);
    if (exposure.mcp.profile && (exposure.mcp.risk !== 'L1' || !exposure.security.scopes.includes('profile:read')))
      problems.push(`${where}: the profile is a personal read (L1) under profile:read`);
    if (
      exposure.security.caller === 'signed-in' &&
      exposure.mcp.risk !== 'L1' &&
      !exposure.security.scopes.some(scope => scope.endsWith(':write'))
    )
      problems.push(`${where}: a write (${exposure.mcp.risk}) needs a :write scope`);
    if (exposure.security.scopes_of) {
      const served = approvalScopes(exposures);
      const listed = [...exposure.security.scopes].sort();
      if (listed.join(' ') !== served.join(' '))
        problems.push(
          `${where}: its scopes are those of the operations it serves (ADR 116), ${served.join(', ')}, not ${listed.join(', ')}`,
        );
    }
  }
  return problems;
}

/** Every scope an operation that runs on an approval names, sorted: what a tool that serves any of them may be held to (ADR 116). */
export function approvalScopes(exposures: Exposure[]): string[] {
  const scopes = new Set(
    exposures.filter(exposure => exposure.mcp.approval === 'required').flatMap(exposure => exposure.security.scopes),
  );
  return [...scopes].sort();
}
