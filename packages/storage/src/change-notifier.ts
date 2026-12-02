// `ChangeNotifier` of Flutter for the ported models (Library, Player, Metronome): listeners are called in the order
// they were added; one removed while others are being called is not called any more, one added meanwhile only from
// the next time. An error of a listener does not stop the others; it is reported (`ChangeNotifier.onError`). After
// `dispose` no listener can be added (an error, as Flutter asserts); notifying then does nothing.
export type Listener = () => void;

export class ChangeNotifier {
  /** Where errors of listeners go (FlutterError.reportError in Flutter). */
  static onError: (error: unknown) => void = (error) => console.error(error);

  #listeners: Listener[] = [];
  #disposed = false;

  addListener(listener: Listener): void {
    if (this.#disposed) throw new Error(`A ${this.constructor.name} was used after being disposed.`);
    this.#listeners.push(listener);
  }

  removeListener(listener: Listener): void {
    const i = this.#listeners.indexOf(listener);
    if (i >= 0) this.#listeners.splice(i, 1);
  }

  get hasListeners(): boolean {
    return this.#listeners.length > 0;
  }

  notifyListeners(): void {
    // after `dispose` the list is empty and stays so: nothing is called
    for (const listener of [...this.#listeners]) {
      if (!this.#listeners.includes(listener)) continue;
      try {
        listener();
      } catch (e) {
        ChangeNotifier.onError(e);
      }
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.#listeners = [];
  }
}
