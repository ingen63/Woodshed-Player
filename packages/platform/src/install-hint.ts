// #39/AK6: on iPhone and iPad the browser offers no install prompt; the app shows a hint «Add to Home Screen» while it
// runs in the browser and not as the installed app. Pure, as app/lib/app/install_hint.dart; the browser platform
// passes the browser's values.

/** iPhone, iPod or iPad. iPadOS reports itself as «Macintosh» but has a touch screen. */
export function isIosBrowser(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1);
}

/** The hint shows on iPhone and iPad as long as the app is not started from the home screen (`standalone`). */
export function wantsInstallHint(o: { userAgent: string; maxTouchPoints: number; standalone: boolean }): boolean {
  return !o.standalone && isIosBrowser(o.userAgent, o.maxTouchPoints);
}
