import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { keepPhoto, readPhoto, removeOnRefusal, roomForOne } from '@Contexts/Experiences/Application/ExperiencePhotos';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperiencePhotoFetcher } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFetcher';
import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { IExperiencePhotoNormaliser } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoNormaliser';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { photoViewOf } from '@Contexts/Experiences/Domain/Experience/ReadModels';

import { AddExperiencePhotoFromUrlCommandEvent } from './AddExperiencePhotoFromUrlCommandEvent';

/**
 * Its organiser adds a photo to an experience from an address (the experience-catalog storm, as a listing's): the assistant's way. Who
 * acts, and whether the experience has room, are decided before the address is fetched; Akoste then fetches what it holds through the
 * port named for it, with its guards — an address it may not fetch is `PhotoUrlNotAllowed`, one it cannot reach `PhotoUnreachable` —
 * and the bytes take the same way as the bytes the site sends. The answer is the photo as it is read.
 */
export class AddExperiencePhotoFromUrlCommandHandler extends CommandHandler<AddExperiencePhotoFromUrlCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly files: IExperiencePhotoFiles,
    private readonly fetcher: IExperiencePhotoFetcher,
    private readonly normaliser: IExperiencePhotoNormaliser,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: AddExperiencePhotoFromUrlCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;
    const actor = await actorIn(experience.data.organiser.organisationId, by.data, this.organisers);
    const room = roomForOne(experience.data, actor);
    if (room.isFailure()) return room;

    const fetched = await this.fetcher.fetch(payload.url);
    if (fetched.isFailure()) return fetched;
    const read = await readPhoto(fetched.data.name, fetched.data.bytes, this.normaliser);
    if (read.isFailure()) return read;
    const object = await keepPhoto(experience.data._id.value, read.data, this.files);
    if (object.isFailure()) return object;
    const added = await removeOnRefusal(
      experience.data.addPhoto(actor, read.data.file, object.data, this.clock()),
      object.data,
      this.files,
    );
    if (added.isFailure()) return added;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) {
      await this.files.remove(added.data.key);
      return saved;
    }

    this.publishDomainEvents(experience.data, context);
    return Result.ok(photoViewOf(added.data));
  }
}
