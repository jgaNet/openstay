import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * What the operators watch (ADR 211): served on a port of its own, never the API's; each request counted by its route's template and
 * its status, never by what the path names; the database's waits and counts beside them.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: await createEphemeralUrl(), metricsPort: 0 });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const scrape = async () => (await fetch(`${app.metricsAddress}/metrics`)).text();

describe('The metrics (ADR 211)', () => {
  it('are served on their own port, and not by the API', async () => {
    expect(app.metricsAddress).toBeDefined();
    expect(app.metricsAddress).not.toBe(app.address);
    expect((await fetch(`${app.address}/metrics`)).status).toBe(404);
    expect((await fetch(`${api}/metrics`)).status).toBe(404);
    expect((await fetch(`${app.metricsAddress}/anything`)).status).toBe(404);
  });

  it('count each request by its route template and status, never by the ids or the address it names', async () => {
    const secret = 'listing-of-somebody-0a9f';
    expect((await fetch(`${api}/listings/${secret}`)).status).toBe(404);
    expect((await fetch(`${api}/no/such/path/${secret}`)).status).toBe(404);
    await fetch(`${api}/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'watched@example.com', password: 'a-long-password', roles: ['traveller'] }),
    });

    const text = await scrape();
    expect(text).toMatch(
      new RegExp(
        `akoste_http_request_duration_seconds_count\\{method="GET",route="/${app.apiPrefix}/listings/:id",status="404"\\} 1`,
      ),
    );
    expect(text).toMatch(
      /akoste_http_request_duration_seconds_count\{method="GET",route="unmatched",status="404"\} [1-9]/,
    );
    expect(text).toMatch(
      /akoste_http_request_duration_seconds_bucket\{le="0.5",method="POST",route="[^"]*\/accounts",status="202"\} 1/,
    );
    expect(text).not.toContain(secret);
    expect(text).not.toContain('watched@example.com');
  });

  it("say how long write transactions waited and were held, the pool's connections, and the counts the operators watch", async () => {
    const text = await scrape();
    expect(text).toMatch(/akoste_db_write_wait_seconds_count [1-9]/);
    expect(text).toMatch(/akoste_db_write_held_seconds_count\{outcome="committed"\} [1-9]/);
    expect(text).toMatch(/akoste_db_connections\{state="total"\} \d+/);
    for (const name of [
      'akoste_outbox_waiting',
      'akoste_approvals_running',
      'akoste_provider_requests_uncertain',
      'akoste_provider_requests_held',
      'akoste_calendar_conflicts',
    ]) {
      expect(text).toMatch(new RegExp(`^${name} \\d+$`, 'm'));
    }
    expect(text).not.toMatch(/akoste_metrics_read_failures_total\{/);
    expect(text).toMatch(/akoste_process_resident_memory_bytes \d+/);
  });
});
