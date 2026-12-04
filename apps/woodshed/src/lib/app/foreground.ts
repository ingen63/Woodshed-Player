// #194: the return to the foreground triggers a sync (#37), as AppLifecycleListener(onResume) of
// app/lib/ui/home_page.dart. The page counts as away once it is hidden (another app or tab, the phone locked), frozen
// in the browser's page cache or, on the desktop, its window lost the focus; it is back once it is visible, shown from
// that cache or its window has the focus again. Each return counts once; the start and clicks inside the app, without
// having been away, count not at all.

/** What the page offers (`document` and `window` of the browser and of the WebView of Tauri). */
export interface PageEvents {
  /** `document.visibilityState`. */
  readonly visibilityState: string;
  /** `document.addEventListener`. */
  onDocument(type: 'visibilitychange', handler: () => void): void;
  /** `window.addEventListener`. */
  onWindow(type: 'blur' | 'focus' | 'pagehide' | 'pageshow', handler: () => void): void;
}

/** Calls `resumed` whenever the page comes back to the foreground. */
export function followForeground(page: PageEvents, resumed: () => void): void {
  let away = false;
  const leave = (): void => {
    away = true;
  };
  const back = (): void => {
    if (!away) return;
    away = false;
    resumed();
  };
  page.onDocument('visibilitychange', () => (page.visibilityState === 'visible' ? back() : leave()));
  page.onWindow('pagehide', leave);
  page.onWindow('pageshow', back);
  page.onWindow('blur', leave);
  page.onWindow('focus', back);
}
