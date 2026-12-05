import { IProviderGrants } from '@Contexts/Accounts/Application/Ports/IProviderGrants';

type Fetch = typeof fetch;

/**
 * The grants Auth0 keeps of a person's consent to a client (ADR 103's addendum, ADR 104): deleted through the Management API,
 * from a machine-to-machine application that holds `delete:grants` and `read:grants` (deployments/auth0, `--grants-app`). The
 * Management API token is asked for with the client credentials and kept until shortly before it expires. An issuer that is
 * not this tenant is nobody's business here: nothing is called.
 */
export class Auth0ProviderGrants implements IProviderGrants {
  readonly #issuer: string;
  readonly #tokenUrl: string;
  readonly #api: string;
  #token: { value: string; until: number } | null = null;

  constructor(
    domain: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly fetchImpl: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    const host = domain.replace(/^https?:\/\//, '').replace(/\/$/, '');
    this.#issuer = `https://${host}/`;
    this.#tokenUrl = `https://${host}/oauth/token`;
    this.#api = `https://${host}/api/v2`;
  }

  async revoke(issuer: string, subject: string, clientId: string): Promise<void> {
    if (issuer !== this.#issuer) return;
    const token = await this.managementToken();
    const query = `user_id=${encodeURIComponent(subject)}&client_id=${encodeURIComponent(clientId)}`;
    const grants = (await this.call(token, 'GET', `/grants?${query}`)) as { id: string }[] | undefined;
    for (const grant of grants ?? []) await this.call(token, 'DELETE', `/grants/${encodeURIComponent(grant.id)}`);
  }

  private async managementToken(): Promise<string> {
    if (this.#token && this.#token.until > this.now()) return this.#token.value;
    const response = await this.fetchImpl(this.#tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: this.clientId,
        client_secret: this.clientSecret,
        audience: `${this.#api}/`,
      }),
    });
    if (!response.ok) throw new Error(`Auth0 refused the Management API token: ${response.status}`);
    const { access_token: value, expires_in: seconds } = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.#token = { value, until: this.now() + Math.max(0, seconds - 60) * 1000 };
    return value;
  }

  private async call(token: string, method: 'GET' | 'DELETE', path: string): Promise<unknown> {
    const response = await this.fetchImpl(`${this.#api}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Auth0 answered ${response.status} to ${method} ${path}`);
    if (response.status === 204) return undefined;
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  }
}
