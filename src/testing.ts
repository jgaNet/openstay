import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { Application, createApplication } from './app';

/** A fresh database file in its own temporary directory. */
export function temporaryDatabase(): { path: string; remove(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'openstay-'));
  return { path: join(dir, 'openstay.db'), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies are whatever the API answers
type Json = any;

export interface TestClient {
  app: Application;
  request(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; body: Json }>;
  close(): Promise<void>;
}

/** Starts the application on a fresh database, and a client for its API. */
export async function startTestApplication(
  databasePath?: string,
  options: { quoteTtlSeconds?: number; bookingRequestTtlSeconds?: number; notifyUrl?: string } = {},
): Promise<TestClient> {
  const database = databasePath ? undefined : temporaryDatabase();
  const app = await createApplication({ databasePath: databasePath ?? database!.path, ...options });
  await app.start(0);
  return {
    app,
    async request(method, path, body, token) {
      const headers: Record<string, string> = {};
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (token) headers.authorization = `Bearer ${token}`;
      const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : undefined };
    },
    async close() {
      await app.stop();
      database?.remove();
    },
  };
}

/** A port nothing listens on now. */
export function freePort(): Promise<number> {
  return new Promise(resolve => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

/** Starts the real server entry point in its own process, as `yarn start` does, and waits until it listens. */
export async function startServer(
  databasePath: string,
  port: number,
  env: Record<string, string> = {},
): Promise<ChildProcessWithoutNullStreams> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), DATABASE_PATH: databasePath, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()));
  await new Promise<void>((resolve, reject) => {
    child.stdout.on('data', (chunk: Buffer) => chunk.toString().includes('listening') && resolve());
    child.on('exit', code => reject(new Error(`server exited with ${code}: ${errors}`)));
  });
  return child;
}

/** Stops a server started by `startServer` at once, as a crash would. */
export async function killServer(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGKILL');
  await exited;
}
