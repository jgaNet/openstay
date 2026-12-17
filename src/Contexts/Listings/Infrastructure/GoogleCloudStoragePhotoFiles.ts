import { importPKCS8, SignJWT } from 'jose';

import { IResult, Result } from '@Architecture/Domain';

import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { PhotoStoreUnavailable } from '@Contexts/Listings/Application/PhotoExceptions';
import { systemClock } from '@Architecture/Infrastructure/Clock/SystemClock';

/** What the adapter needs to speak to the bucket, from the composition root's configuration (`GCS_*`); never a value in the tree. */
export interface GoogleCloudStorageOptions {
  /** The bucket's name; it is in Europe, and serves its objects publicly, with no listing (ADR 108). */
  bucket: string;
  /** The service account that writes to the bucket: its email and its private key, PEM (PKCS #8). */
  serviceAccountEmail: string;
  serviceAccountKey: string;
  /** Where the objects are read: `https://storage.googleapis.com/<bucket>` when not set. */
  publicBaseUrl?: string;
  /** The HTTP client, `fetch` when not given: the tests give a fake, and never the network. */
  fetch?: typeof fetch;
  /** The machine's time, for the token's lifetime: the token is the provider's clock's business, not Akoste's. */
  now?: () => Date;
  timeoutMs?: number;
}

const SCOPE = 'https://www.googleapis.com/auth/devstorage.read_write';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const STORAGE = 'https://storage.googleapis.com';
/** A token is used again until this many seconds before it expires. */
const TOKEN_MARGIN_SECONDS = 60;

/**
 * The bucket of Google Cloud Storage the photos are kept in, over its JSON API with plain HTTPS and a service-account token signed with
 * jose (feature listing-photos, ADR 108): no client library, and the architecture unchanged. An object is uploaded in one request
 * under its key with its content type, and read by anyone at the bucket's public address; a delete of an object already gone (404)
 * is no failure. A refusal, a silence or an answer that cannot be read is `PhotoStoreUnavailable`, and nothing is recorded for it.
 * The token (RS256 JWT exchanged at the OAuth endpoint) is cached until shortly before it expires.
 */
export class GoogleCloudStoragePhotoFiles implements IListingPhotoFiles {
  readonly #options: Required<Omit<GoogleCloudStorageOptions, 'publicBaseUrl'>> & { publicBaseUrl: string };
  #token: { value: string; expiresAt: number } | null = null;

  constructor(options: GoogleCloudStorageOptions) {
    this.#options = {
      bucket: options.bucket,
      serviceAccountEmail: options.serviceAccountEmail,
      serviceAccountKey: options.serviceAccountKey.replace(/\\n/g, '\n'),
      publicBaseUrl: (options.publicBaseUrl ?? `${STORAGE}/${encodeURIComponent(options.bucket)}`).replace(/\/+$/, ''),
      fetch: options.fetch ?? fetch,
      // Signed addresses expire on the storage's time, the machine's, never Akoste's offset one.
      now: options.now ?? systemClock,
      timeoutMs: options.timeoutMs ?? 15000,
    };
  }

  async put(key: string, file: { type: string; bytes: Uint8Array }): Promise<IResult<{ url: string }>> {
    try {
      const token = await this.token();
      const url = `${STORAGE}/upload/storage/v1/b/${encodeURIComponent(this.#options.bucket)}/o?uploadType=media&name=${encodeURIComponent(key)}`;
      const response = await this.#options.fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': file.type },
        // A copy over its own buffer: what `fetch` takes as a body, whatever the view the bytes came as.
        body: file.bytes.slice(),
        signal: AbortSignal.timeout(this.#options.timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PhotoStoreUnavailable(`the bucket answered ${response.status} to the upload`));
      }
      await response.body?.cancel().catch(() => undefined);
      return Result.ok({ url: this.urlOf(key) });
    } catch (error) {
      return Result.fail(new PhotoStoreUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }

  /** The object under `key`, downloaded over the JSON API (`alt=media`) with the service account's token; a 404 is no object. */
  async read(key: string): Promise<IResult<{ type: string; bytes: Uint8Array } | null>> {
    try {
      const token = await this.token();
      const url = `${STORAGE}/storage/v1/b/${encodeURIComponent(this.#options.bucket)}/o/${encodeURIComponent(key)}?alt=media`;
      const response = await this.#options.fetch(url, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(this.#options.timeoutMs),
      });
      if (response.status === 404) {
        await response.body?.cancel().catch(() => undefined);
        return Result.ok(null);
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PhotoStoreUnavailable(`the bucket answered ${response.status} to the download`));
      }
      const type = response.headers.get('content-type') ?? 'application/octet-stream';
      return Result.ok({ type, bytes: new Uint8Array(await response.arrayBuffer()) });
    } catch (error) {
      return Result.fail(new PhotoStoreUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }

  async remove(key: string): Promise<IResult<undefined>> {
    try {
      const token = await this.token();
      const url = `${STORAGE}/storage/v1/b/${encodeURIComponent(this.#options.bucket)}/o/${encodeURIComponent(key)}`;
      const response = await this.#options.fetch(url, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(this.#options.timeoutMs),
      });
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok && response.status !== 404) {
        return Result.fail(new PhotoStoreUnavailable(`the bucket answered ${response.status} to the delete`));
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(new PhotoStoreUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }

  /** The public address of the object under `key`: each segment of the key encoded, the slashes kept. */
  private urlOf(key: string): string {
    return `${this.#options.publicBaseUrl}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  /** The access token, signed and exchanged once and used again until shortly before it expires. */
  private async token(): Promise<string> {
    const now = Math.floor(this.#options.now().getTime() / 1000);
    if (this.#token && this.#token.expiresAt - TOKEN_MARGIN_SECONDS > now) return this.#token.value;

    const privateKey = await importPKCS8(this.#options.serviceAccountKey, 'RS256');
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(this.#options.serviceAccountEmail)
      .setAudience(TOKEN_URL)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
    const response = await this.#options.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      signal: AbortSignal.timeout(this.#options.timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`the token endpoint answered ${response.status}`);
    }
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
      throw new Error('the token endpoint answered no token it described');
    }
    this.#token = { value: body.access_token, expiresAt: now + body.expires_in };
    return this.#token.value;
  }
}
