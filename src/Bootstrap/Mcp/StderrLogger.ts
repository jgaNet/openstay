import { Logger } from '@Architecture/Application';

/**
 * The Logger port on the standard error stream, for the STDIO transport: the protocol owns standard output, so a
 * line written there by a logger would corrupt the stream a client reads. Same lines as the console logger, same
 * rule: never a token, never a secret, never a tool's arguments.
 */
export class StderrLogger implements Logger {
  readonly #debug: boolean;

  constructor({ debug }: { debug: boolean }) {
    this.#debug = debug;
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.#write('INFO ', message, meta);
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.#write('WARN ', message, meta);
  }

  error(message: string, error?: unknown, meta?: Record<string, unknown>): void {
    this.#write('ERROR', message, { ...meta, error: error instanceof Error ? error.message : String(error ?? '') });
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    if (this.#debug) this.#write('DEBUG', message, meta);
  }

  #write(level: string, message: string, meta?: Record<string, unknown>): void {
    const trace = typeof meta?.traceId === 'string' ? `[${meta.traceId}] ` : '';
    process.stderr.write(`${level} ${trace}${message}${meta ? ` ${JSON.stringify(meta)}` : ''}\n`);
  }
}
