import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { INarrationSounds } from '@Contexts/Trips/Application/Ports/INarrationSounds';
import { VisitGuideRemovedEvent } from '@Contexts/Trips/Domain/VisitGuide/VisitGuideEvents';

/**
 * A visit's guide was removed, and the sounds of its steps are removed from the store (ADR 240). Told twice, the files are already
 * gone, which is no failure; a store that does not answer leaves a file nobody reads, and the guide stays removed.
 */
export class RemoveGuideSoundsOnGuideRemovedHandler extends EventHandler<VisitGuideRemovedEvent> {
  constructor(private readonly sounds: INarrationSounds) {
    super();
  }

  async execute(event: VisitGuideRemovedEvent): Promise<IResult<unknown>> {
    for (const file of event.payload.soundFiles ?? []) await this.sounds.dropSound(file);
    return Result.ok();
  }
}
