import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { IChannelUpdates } from '@Contexts/Distribution/Application/Ports/IChannelUpdates';
import { FastifyChannelWebhookController } from '@Contexts/Distribution/Presentation/API/REST/Controllers/FastifyChannelWebhookController';
import { FastifyConnectionsController } from '@Contexts/Distribution/Presentation/API/REST/Controllers/FastifyConnectionsController';
import {
  AcceptedResSchema,
  ChannelWebhookResSchema,
  ConnectEstablishmentBodySchema,
  GetChannelActivityResSchema,
  GetChannelConnectionResSchema,
  IdParamsSchema,
  MapRoomTypesBodySchema,
} from '@Contexts/Distribution/Presentation/API/REST/Routes/distribution.routes.schema';

/** Mounted at the root, with the full paths: an establishment's connection to its channel manager, and the connection's commands. */
export const distributionRoutes = function (
  fastify: FastifyInstance,
  { distributionModule }: { distributionModule: Module },
  done: () => void,
) {
  const controller = new FastifyConnectionsController({ module: distributionModule });
  const tags = ['distribution'];

  fastify.post(
    '/establishments/:id/channel-connection',
    { schema: { tags, params: IdParamsSchema, body: ConnectEstablishmentBodySchema, response: AcceptedResSchema } },
    controller.connect.bind(controller),
  );
  fastify.get(
    '/establishments/:id/channel-connection',
    { schema: { tags, params: IdParamsSchema, response: GetChannelConnectionResSchema } },
    controller.readConnection.bind(controller),
  );
  fastify.put(
    '/channel-connections/:id/mapping',
    { schema: { tags, params: IdParamsSchema, body: MapRoomTypesBodySchema, response: AcceptedResSchema } },
    controller.map.bind(controller),
  );
  fastify.post(
    '/channel-connections/:id/pause',
    { schema: { tags, params: IdParamsSchema, response: AcceptedResSchema } },
    controller.pause.bind(controller),
  );
  fastify.post(
    '/channel-connections/:id/resume',
    { schema: { tags, params: IdParamsSchema, response: AcceptedResSchema } },
    controller.resume.bind(controller),
  );
  fastify.post(
    '/channel-connections/:id/disconnect',
    { schema: { tags, params: IdParamsSchema, response: AcceptedResSchema } },
    controller.disconnect.bind(controller),
  );
  fastify.get(
    '/channel-connections/:id/activity',
    { schema: { tags, params: IdParamsSchema, response: GetChannelActivityResSchema } },
    controller.readActivity.bind(controller),
  );

  done();
};

/**
 * The channel manager's webhook, at `POST /channel-manager/webhook` (ADR 149). The channel manager's key is checked over the request as
 * it was sent, so this route keeps the JSON body as text and the controller reads it: the parser is scoped to this plugin, and the other
 * routes keep the default one, as the payment provider's webhook does.
 */
export const channelWebhookRoutes = function (
  fastify: FastifyInstance,
  { updates }: { updates: IChannelUpdates },
  done: () => void,
) {
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, next) => {
    next(null, body);
  });

  const controller = new FastifyChannelWebhookController({ updates });
  fastify.post(
    '/channel-manager/webhook',
    { schema: { tags: ['distribution'], response: ChannelWebhookResSchema } },
    controller.receive.bind(controller),
  );

  done();
};
