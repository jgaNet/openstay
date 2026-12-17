import { CommandEvent } from '@Architecture/Domain';

/**
 * A file an import is given (as a listing's import, the import-listing-photos storm): the provider that holds it and its id for the
 * file, which together are the photo's source and never change; the temporary address it is read from, which is neither kept nor
 * written anywhere; and, optionally, its name.
 */
export interface ExperiencePhotoImportFile {
  provider: string;
  fileId: string;
  url: string;
  name?: string;
}

/** An organiser's assistant imports one to twenty files into an experience, each answered on its own. */
export class ImportExperiencePhotosCommandEvent extends CommandEvent<{
  experienceId: string;
  photos: ExperiencePhotoImportFile[];
}> {}
