import { IResult, Result } from '@Architecture/Domain';

import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';

/**
 * No channel manager configured (neither CHANNEX_API_KEY nor CHANNEX_BASE_URL): every reservation is answered `unconfigured`, so that it
 * is noted as not told, rather than tried again for ever.
 */
export class NoChannelManager implements IChannelManager {
  async tell(): Promise<IResult<'told' | 'unconfigured'>> {
    return Result.ok('unconfigured');
  }
}
