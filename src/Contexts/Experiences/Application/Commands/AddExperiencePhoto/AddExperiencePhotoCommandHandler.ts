import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { keepPhoto, readPhoto, removeOnRefusal, roomForOne } from '@Contexts/Experiences/Application/ExperiencePhotos';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { IExperiencePhotoNormaliser } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoNormaliser';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { photoViewOf } from '@Contexts/Experiences/Domain/Experience/ReadModels';

import { AddExperiencePhotoCommandEvent } from './AddExperiencePhotoCommandEvent';

/**
 * Its organiser adds a photo to an experience from its bytes (the experience-catalog storm, as a listing's): who acts, and whether the
 * experience has room, are decided before a byte is kept; the file is held to the rules of a photo, normalised, kept in the object
 * store under the experience's key, and taken by the experience — the object removed again should the experience refuse it or the
 * save fail. The answer is the photo as it is read: its id, its public address, its type, its size and the time.
 */
export class AddExperiencePhotoCommandHandler extends CommandHandler<AddExperiencePhotoCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly files: IExperiencePhotoFiles,
    private readonly normaliser: IExperiencePhotoNormaliser,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AddExperiencePhotoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;
    const actor = await actorIn(experience.data.organiser.organisationId, by.data, this.organisers);
    const room = roomForOne(experience.data, actor);
    if (room.isFailure()) return room;

    const read = await readPhoto(payload.name, payload.bytes, this.normaliser);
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
