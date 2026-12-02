// Domain logic of the app (pure TypeScript, R-A1: no Tauri, no window/document/navigator): player, play queue,
// metronome and time format, ported from app/lib/ in M6 (#173).
export * from './loop-ramp.ts';
export * from './metronome-controller.ts';
export * from './metronome-settings.ts';
export * from './play-queue.ts';
export * from './player-service.ts';
export * from './practice-session.ts';
export * from './tap-tempo.ts';
export * from './time-format.ts';

export const appName = 'Woodshed Player';
