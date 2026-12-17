import { FastifyInstance } from 'fastify';

/** A local stand-in for the bucket, as the route reads it: the bytes under a key with their type, or null when it holds none. */
export interface LocalPhotoStore {
  get(key: string): Promise<{ type: string; bytes: Uint8Array } | null>;
}

/**
 * The bytes of the photos when the local stand-in for the bucket is wired (`PHOTOS_LOCAL=true`, feature listing-photos, ADR 108): the
 * objects the stand-ins keep in the database — Listings' under `listings/`, Experiences' under `experiences/` (the experience-catalog
 * storm) — served by this server at `GET /photos/{key}`, the address their `put` answers; the first store that holds the key answers. It
 * is the composition root's, not a context's: with the bucket, nothing of Akoste serves a photo, and no route exists.
 */
export const localPhotoRoutes = function (
  fastify: FastifyInstance,
  { stores }: { stores: LocalPhotoStore[] },
  done: () => void,
) {
  fastify.get('/photos/*', async (req, reply) => {
    const key = (req.params as { '*': string })['*'];
    for (const store of stores) {
      const object = await store.get(key);
      if (!object) continue;
      return reply
        .header('content-type', object.type)
        .header('cache-control', 'public, max-age=31536000, immutable')
        .send(Buffer.from(object.bytes));
    }
    return reply.code(404).send({ message: 'No such photo' });
  });
  done();
};
