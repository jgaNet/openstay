import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  options: { quoteTtlSeconds?: number } = {},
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
