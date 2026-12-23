import { Role } from '@SharedKernel/Domain';
import { CommandEvent } from '@Architecture/Domain';
import { ExecutionContext } from '@Architecture/Application';

export interface AuthInfo {
  subjectId: string;
  role: Role;
  /** The administrator acting as the subject, when the token is an acting session's (ADR 125); absent otherwise. */
  actingAdministratorId?: string;
}

/** The client a delegated token names, acting for the caller (ADR 104): its id, and the scopes the token carries. */
export interface AgentInfo {
  clientId: string;
  scopes: string[];
}

/** How a command answered at once answers its success, and how long it waits for it. */
export interface AwaitCommandOptions {
  /** The status of a success: 200 by default (201 for a request that creates something, with `{ id }`). */
  status?: number;
  /**
   * The body of a success, from the operation's result: the result itself by default. It may be awaited: what the transport issues
   * from the result and never keeps in the operation (an acting session's token, ADR 125) is made here.
   */
  present?: (result: unknown) => unknown;
  /** How long to wait for the outcome before answering `202 { operationId }` (DEFAULT_OUTCOME_TIMEOUT_MS). */
  timeoutMs?: number;
}

/** What the two request hooks of FastifyApplication.ts attach to every Fastify request. */
declare module 'fastify' {
  interface FastifyRequest {
    /** Who is calling: anonymous (a guest) unless the authentication given to the transport says otherwise. */
    auth: AuthInfo;
    /** The client acting for the caller, when the token is the authorization server's; absent for the account's own token or none. */
    agent?: AgentInfo;
    /** Set by the preHandler hook: the request's trace, caller, bus, unit of work and logger. */
    executionContext: ExecutionContext;
  }

  /**
   * The one way a route asks for a command (ADR 53). A caller nobody signed in is answered `401` at
   * once, and nothing is published, unless the command's handler is marked `anonymous`.
   */
  interface FastifyReply {
    /** A command whose outcome is read later: `202 { operationId }`, once the command is stored (ADR 219). */
    acceptCommand(command: CommandEvent<unknown>): Promise<FastifyReply>;
    /** A command answered at once: its success, or a `4xx` named by the rule that refused it. */
    awaitCommand(command: CommandEvent<unknown>, options?: AwaitCommandOptions): Promise<FastifyReply>;
  }
}
