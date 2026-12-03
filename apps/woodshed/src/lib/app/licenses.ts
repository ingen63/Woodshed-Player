// #179 (#27/AK4, #119/AK1, #119/AK2): the licence texts the app shows under «About Woodshed Player» › «View licenses»,
// as the licence page of the Flutter app: the app's MIT licence, the fonts (SIL OFL 1.1) and the libraries of the audio
// engine, on every platform (the WASM core holds the same libraries); LAME (LGPL, #141) only where the app carries it
// (the Mac app with its MP3 export). The texts are the verbatim copies in app/assets (packages/audio-core/third_party
// for the core), taken into the build by Vite.
import appLicense from '../../../../../LICENSE?raw';
import interLicense from '../../../../../app/assets/fonts/inter/OFL.txt?raw';
import monoLicense from '../../../../../app/assets/fonts/jetbrains-mono/OFL.txt?raw';
import flacLicense from '../../../../../app/assets/licenses/flac/COPYING.Xiph?raw';
import lameLicense from '../../../../../app/assets/licenses/lame/LICENSE.txt?raw';
import miniaudioLicense from '../../../../../app/assets/licenses/miniaudio/LICENSE?raw';
import linearLicense from '../../../../../app/assets/licenses/signalsmith-linear/LICENSE.txt?raw';
import stretchLicense from '../../../../../app/assets/licenses/signalsmith-stretch/LICENSE.txt?raw';
import { appName } from '../domain/index.ts';

/** One entry of the licence list: what it covers and its full text. */
export interface LicenseEntry {
  readonly name: string;
  readonly text: string;
}

/** The licences of the app; `withLame` where the app carries LAME for the MP3 export. */
export function licenses(withLame: boolean): LicenseEntry[] {
  const list: LicenseEntry[] = [
    { name: appName, text: appLicense },
    { name: 'Inter', text: interLicense },
    { name: 'JetBrains Mono', text: monoLicense },
    { name: 'miniaudio', text: miniaudioLicense },
    { name: 'Signalsmith Stretch', text: stretchLicense },
    { name: 'Signalsmith Linear', text: linearLicense },
    { name: 'libFLAC', text: flacLicense },
  ];
  if (withLame) list.push({ name: 'LAME', text: lameLicense });
  return list;
}
