import { messages } from '../i18n/messages'

type ScoreErrorKey =
  | 'invalidXml'
  | 'invalidScoreRoot'
  | 'noMeasures'
  | 'missingPart'
  | 'entryTooLarge'
  | 'archiveTooLarge'
  | 'missingManifest'
  | 'missingArchiveScore'

export class ScoreError extends Error {
  constructor(readonly key: ScoreErrorKey) {
    super(messages.en[key])
    this.name = 'ScoreError'
  }
}
