import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { PassportPhotoFile } from '@Contexts/Accounts/Domain/Passport/PassportPhotoFile';
import { FastifyPassportController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyPassportController';
import {
  AcceptedResSchema,
  DescribePassportBodySchema,
  GetMyPassportResSchema,
  GetPassportPhotoUploadLinkResSchema,
  OpenPassportPhotoUploadLinkResSchema,
  GetTravellerPassportResSchema,
  ReportPassportPhotoBodySchema,
  SetPassportPhotoFromUrlBodySchema,
  SetPassportVisibilityBodySchema,
  SetTravelPreferencesBodySchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/passport.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): a traveller describes their passport, chooses what a host sees of it, sets its
 * photo and their travel preferences, and reads it; a host reads the passport of a traveller who asked them, and may report its
 * photo (ADR 145). Each part is replaced wholesale; removing the photo is an action, as every removal is (ADR 53). The photo is
 * its bytes, under the body limit of the domain's cap, so a larger body is a 413 before anything runs.
 */
export const passportRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPassportController({ module: accountsModule });
  const tags = ['accounts'];
  // A photo's body is the file itself, as a listing photo's is; the parser is scoped to this plugin.
  fastify.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, next) => {
    next(null, body);
  });

  fastify.get(
    '/accounts/me/passport',
    { schema: { tags, response: GetMyPassportResSchema } },
    controller.mine.bind(controller),
  );
  fastify.put(
    '/accounts/me/passport',
    { schema: { tags, body: DescribePassportBodySchema, response: AcceptedResSchema } },
    controller.describe.bind(controller),
  );
  fastify.put(
    '/accounts/me/passport/visibility',
    { schema: { tags, body: SetPassportVisibilityBodySchema, response: AcceptedResSchema } },
    controller.setVisibility.bind(controller),
  );
  fastify.put(
    '/accounts/me/passport/photo',
    { bodyLimit: PassportPhotoFile.MAX_BYTES, schema: { tags, response: AcceptedResSchema } },
    controller.setPhoto.bind(controller),
  );
  fastify.post(
    '/accounts/me/passport/photo/from-url',
    { schema: { tags, body: SetPassportPhotoFromUrlBodySchema, response: AcceptedResSchema } },
    controller.setPhotoFromUrl.bind(controller),
  );
  // An upload link for the photo (as a listing's, ADR 130): opened by the traveller and answered at once, since the assistant hands
  // it on; read and sent through by whoever holds it, without signing in — the secret in the path is the proof.
  fastify.post(
    '/accounts/me/passport/photo-upload-link/open',
    { schema: { tags, response: OpenPassportPhotoUploadLinkResSchema } },
    controller.openPhotoUploadLink.bind(controller),
  );
  fastify.get(
    '/passport-photo-upload-links/:secret',
    { schema: { tags, response: GetPassportPhotoUploadLinkResSchema } },
    controller.photoUploadLink.bind(controller),
  );
  fastify.put(
    '/passport-photo-upload-links/:secret/photo',
    { bodyLimit: PassportPhotoFile.MAX_BYTES, schema: { tags, response: AcceptedResSchema } },
    controller.setPhotoByLink.bind(controller),
  );
  fastify.post(
    '/accounts/me/passport/photo/remove',
    { schema: { tags, response: AcceptedResSchema } },
    controller.removePhoto.bind(controller),
  );
  fastify.put(
    '/accounts/me/passport/preferences',
    { schema: { tags, body: SetTravelPreferencesBodySchema, response: AcceptedResSchema } },
    controller.setPreferences.bind(controller),
  );
  fastify.get(
    '/accounts/:id/passport',
    { schema: { tags, response: GetTravellerPassportResSchema } },
    controller.traveller.bind(controller),
  );
  fastify.post(
    '/accounts/:id/passport/photo/report',
    { schema: { tags, body: ReportPassportPhotoBodySchema, response: AcceptedResSchema } },
    controller.reportPhoto.bind(controller),
  );
  fastify.get('/accounts/passport-photos/:id', controller.photo.bind(controller));

  done();
};
