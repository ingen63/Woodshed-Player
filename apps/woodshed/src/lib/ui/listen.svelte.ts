// #175: Svelte 5 and the ChangeNotifiers of the app (as ListenableBuilder in Flutter): a component reads `version` in a
// `$derived` and is drawn again whenever one of the sources notifies.

/** Something that tells listeners of changes (ChangeNotifier, ValueNotifier). */
export interface Listenable {
  addListener(listener: () => void): void;
  removeListener(listener: () => void): void;
}

/** A counter that grows with every notice of `sources` while the component lives. */
export function listen(...sources: Listenable[]): { readonly version: number } {
  let version = $state(0);
  $effect(() => {
    const bump = () => {
      version++;
    };
    for (const s of sources) s.addListener(bump);
    return () => {
      for (const s of sources) s.removeListener(bump);
    };
  });
  return {
    get version() {
      return version;
    },
  };
}
