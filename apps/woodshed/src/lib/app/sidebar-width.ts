// #129: width of the library sidebar beside the player (desktop layout), as app/lib/app/sidebar_width.dart. The user
// drags its edge; the width chosen is kept per device (`device.json`).

/** Width on first start and after a double click on the edge. */
export const sidebarDefaultWidth = 280;
/** Narrowest sidebar: the five buttons of the header fit beside each other also at touch size (48 pt), and a track
 *  title keeps about 110 pt. */
export const sidebarMinWidth = 260;
/** Widest sidebar in a large window. */
export const sidebarMaxWidth = 480;
/** Width the player beside the sidebar keeps at least, so that every control stays usable. */
export const playerMinWidth = 600;

/** Width of the sidebar shown in a window `windowWidth` wide when `chosen` was chosen (null: the default). */
export function sidebarWidth(chosen: number | null, windowWidth: number): number {
  const widest = Math.max(sidebarMinWidth, Math.min(sidebarMaxWidth, windowWidth - playerMinWidth));
  return Math.min(Math.max(chosen ?? sidebarDefaultWidth, sidebarMinWidth), widest);
}
