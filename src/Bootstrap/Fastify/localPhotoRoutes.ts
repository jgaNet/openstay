import { FastifyInstance } from 'fastify';

import { PostgresListingPhotoFiles } from '@Contexts/Listings/Infrastructure/PostgresListingPhotoFiles';

/**
 * The bytes of the photos when the local stand-in for the bucket is wired (`PHOTOS_LOCAL=true`, feature listing-photos, ADR 108): the
 * objects the stand-in keeps in the database, served by this server at `GET /photos/{key}`, the address its `put` answers. It is the
 * composition root's, not Listings': with the bucket, nothing of Port Ouvert serves a photo, and no route exists.
 */
export const localPhotoRoutes = function (
  fastify: FastifyInstance,
  { photoFiles }: { photoFiles: PostgresListingPhotoFiles },
  done: () => void,
) {
  fastify.get('/photos/*', async (req, reply) => {
    const key = (req.params as { '*': string })['*'];
    const object = await photoFiles.get(key);
    if (!object) return reply.code(404).send({ message: 'No such photo' });
    return reply
      .header('content-type', object.type)
      .header('cache-control', 'public, max-age=31536000, immutable')
      .send(Buffer.from(object.bytes));
  });
  done();
};
