// #141 (#175): what the views need of the export of tracks as MP3 files (track_export.dart). The exporter itself (the
// file, the cloud, the encoder of the core) comes with the platform integration (M9); until then the app has none
// and offers no export.
import type { Track } from '@woodshed/storage';

/** Why one track was not exported (#141/AK13); the view names it with the title. */
export type ExportProblem = 'notLoaded' | 'format' | 'encoderMissing' | 'write' | 'failed';

export interface ExportFailure {
  readonly track: Track;
  readonly problem: ExportProblem;
}

export interface ExportResult {
  /** Names of the files written, in order. */
  readonly exported: readonly string[];
  readonly failures: readonly ExportFailure[];
  /** Stopped by the user (AK12); the files written before stay. */
  readonly cancelled: boolean;
}

/** Progress: track `index` (from 0) of `total`, `fraction` of it done. */
export type ExportProgress = (index: number, total: number, fraction: number) => void;

export interface TrackExporter {
  /** Exports `tracks` into `folder`; `cancel` resolving stops after the current block (AK12). */
  run(
    tracks: readonly Track[],
    folder: string,
    o: { cancel: Promise<void>; progress: ExportProgress },
  ): Promise<ExportResult>;
}
