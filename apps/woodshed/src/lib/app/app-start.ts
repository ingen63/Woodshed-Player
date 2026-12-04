// #192: the start of the app in the browser and on the desktop (boot/boot.ts), as app/lib/app/app_start.dart: the
// library, the metronome and the controller, then the sync in the background. Without `start()` the chosen sync was
// never opened: no stored sign-in was read, Google's answer after the sign-in in the browser was dropped and no file
// came from the cloud. Starting the sync never holds up the first frame (#54/AK1): with a stored sign-in it reads the
// token store, renews the token and runs a whole sync, which can wait for a network that does not answer.
import { AppController, type AppControllerOptions } from './app-controller.ts';

/** Starts the sync of `controller` in the background; returns at once. A failed start leaves the app without a sync
 *  this run (the settings offer to sign in again). */
export function startInBackground(controller: AppController): void {
  controller.start().catch(() => undefined);
}

/** Loads the library and the metronome, creates the controller and starts its sync in the background (#192/AK1). */
export async function startApp(o: AppControllerOptions): Promise<AppController> {
  await o.library.load();
  // #141/AK3: in the background, once per device
  void o.library.fillYears();
  await o.metronome.restore();
  const controller = new AppController(o);
  startInBackground(controller);
  return controller;
}
