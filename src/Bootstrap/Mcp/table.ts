import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { ExposedOperation } from './exposure';

/**
 * What every entry of the transport's table is made of (ADR 99): the operation, its input and output schemas — the route's,
 * imported, never copied — and how it runs; with the helpers the tables share to map a tool's input to a handler's input the
 * way a controller maps a request.
 */
export type JsonSchema = Record<string, unknown>;

/**
 * Where the server is served, for an answer that hands out an address (ADR 227): `api` is the API's public address, its public URL
 * and the prefix its routes are mounted at, so that an address a calendar application is given is whole.
 */
export interface Served {
  api: string;
}

export interface Operation extends ExposedOperation {
  input: JsonSchema;
  /** The answer's schema, an object; absent where the route has none (the tool then answers unschematised JSON). */
  output?: JsonSchema;
  run(
    input: Record<string, unknown>,
    context: ExecutionContext,
    application: Application,
    served: Served,
  ): Promise<IResult<unknown>>;
  /**
   * True of an operation about the administrator's own acting session (ADR 125), or about their own approvals (ADR 158): it runs as
   * the administrator even while their session is open, when every other call of theirs runs as the account they act as. An
   * approval is always the person's behind the assistant: never asked of, nor granted for, the account an administrator acts as.
   */
  asAdministrator?: boolean;
  /** The command the operation publishes, for the transport to ask who may reach it; queries have none. */
  command?(input: Record<string, unknown>): CommandEvent<unknown>;
  /**
   * What the tool answers once its command ran, given the command's result: the read that follows it (ADR 119). An operation that
   * runs on an approval has one, so that a call made with an approval already executed answers the same thing without running the
   * command again, from the result the approval keeps.
   */
  answer?(
    input: Record<string, unknown>,
    result: unknown,
    context: ExecutionContext,
    application: Application,
  ): Promise<IResult<unknown>>;
}

export type Answers = { 200?: JsonSchema } | JsonSchema;
/** The route's 200 answer, as a tool's output schema: an object as it is, a list under `items`. */
export const answer = (schemas: Answers): JsonSchema => {
  const ok = ((schemas as { 200?: JsonSchema })[200] ?? schemas) as JsonSchema;
  return ok.type === 'array' ? { type: 'object', required: ['items'], properties: { items: ok } } : ok;
};
export const listed = (data: unknown): unknown => (Array.isArray(data) ? { items: data } : data);
export const withLanguage = (schema: JsonSchema): JsonSchema => ({
  ...schema,
  properties: {
    ...(schema.properties as Record<string, unknown>),
    language: { type: 'string', description: 'The language wanted (an Accept-Language value)' },
  },
});
export const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** The input of an action on a thing that runs on an approval (ADR 100): the thing's id, and the approval's, as the route's optional body carries it. */
export const APPROVED_ACTION_INPUT = (idField: string, idDescription: string, what: string): JsonSchema => ({
  type: 'object',
  required: [idField],
  properties: {
    [idField]: { type: 'string', description: idDescription },
    approvalId: {
      type: 'string',
      description: `The person’s approval of this ${what} (ADR 100), from request_approval once they granted it`,
    },
  },
});

/** A route's body with the thing's id beside it, as the path carries it: the tool's input for a command on a thing. */
export const withId = (idField: string, body: JsonSchema, extra: Record<string, unknown> = {}): JsonSchema => ({
  type: 'object',
  required: [idField, ...((body.required as string[] | undefined) ?? [])],
  properties: { [idField]: { type: 'string' }, ...(body.properties as Record<string, unknown>), ...extra },
});

/** The route's body schema with the ids its path names in front, as a tool's input: a route names them in its path. */
export const underPath = (ids: string[], schema: JsonSchema): JsonSchema => ({
  type: 'object',
  required: [...ids, ...((schema as { required?: string[] }).required ?? [])],
  properties: {
    ...Object.fromEntries(ids.map(id => [id, { type: 'string' }])),
    ...(schema.properties as Record<string, unknown>),
  },
});

export const num = (value: unknown): number => value as number;

/**
 * A command published and waited for, as a route answered at once does (ADR 36): its result as the handler answered it, which the
 * route's result schema then projects; a refusal as the rule's failed Result; one not ended within the deadline as pending.
 */
export async function outcomeOf(command: CommandEvent<unknown>, context: ExecutionContext): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(command, context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
    return Result.fail(new PendingOperation(operation.id));
  return Result.ok(operation.result.data);
}

/** An operation still pending past the deadline: the tool answers its id, to be followed with `get_operation` later. */
export class PendingOperation extends Error {
  readonly type = 'OperationPending';
  constructor(readonly operationId: string) {
    super(`The operation ${operationId} has not ended yet; read it later by its id`);
  }
}
