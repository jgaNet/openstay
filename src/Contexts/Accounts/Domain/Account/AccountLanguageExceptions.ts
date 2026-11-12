import { Exception } from '@Architecture/Domain';

/** A language is two or three letters, optionally a dash and a two-letter region (`en`, `fr`, `en-GB`) (feature 86). */
export class MalformedLanguage extends Exception {
  constructor(tag: string) {
    super({
      service: 'Accounts',
      type: 'MalformedLanguage',
      message: 'A language is two or three letters, optionally a dash and a two-letter region: en, fr, en-GB',
      context: { language: tag },
    });
  }
}
