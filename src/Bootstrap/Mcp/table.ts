import { CommandEvent, IResult } from '@Architecture/Domain';
import { Application, ExecutionContext } from '@Architecture/Application';

import { ExposedOperation } from './exposure';

/**
 * What every entry of the transport's table is made of (ADR 99): the operation, its input and output schemas — the route's,
 * imported, never copied — and how it runs; with the helpers the tables share to map a tool's input to a handler's input the
 * way a controller maps a request.
 */
export type JsonSchema = Record<string, unknown>;

export interface Operation extends ExposedOperation {
  input: JsonSchema;
  /** The answer's schema, an object; absent where the route has none (the tool then answers unschematised JSON). */
  output?: JsonSchema;
  run(input: Record<string, unknown>, context: ExecutionContext, application: Application): Promise<IResult<unknown>>;
  /** The command the operation publishes, for the transport to ask who may reach it; queries have none. */
  command?(input: Record<string, unknown>): CommandEvent<unknown>;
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
    language: { type: 'string', description: 'The language the texts are wanted in (an Accept-Language value)' },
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

/** An operation still pending past the deadline: the tool answers its id, to be followed with `get_operation` later. */
export class PendingOperation extends Error {
  readonly type = 'OperationPending';
  constructor(readonly operationId: string) {
    super(`The operation ${operationId} has not ended yet; read it later by its id`);
  }
}
