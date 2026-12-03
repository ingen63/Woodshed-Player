// #176 (#50/AK6): tag, build date and commit of this build, from the environment of the build (WP_GIT_TAG,
// WP_BUILD_DATE, WP_GIT_COMMIT, as the --dart-define of the Flutter app; vite.config.ts, envPrefix).
import { type BuildInfo, parseBuildInfo } from '@woodshed/platform';

export function buildInfo(): BuildInfo {
  const env = import.meta.env as Record<string, string | undefined>;
  return parseBuildInfo(env['WP_GIT_TAG'], env['WP_BUILD_DATE'], env['WP_GIT_COMMIT']);
}
