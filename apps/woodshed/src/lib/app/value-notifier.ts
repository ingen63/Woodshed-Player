// A value that tells its listeners when it changes, as ValueNotifier of Flutter.
import { ChangeNotifier } from '@woodshed/storage';

export class ValueNotifier<T> extends ChangeNotifier {
  #value: T;

  constructor(value: T) {
    super();
    this.#value = value;
  }

  get value(): T {
    return this.#value;
  }

  /** Listeners hear only of a different value. */
  set value(v: T) {
    if (Object.is(v, this.#value)) return;
    this.#value = v;
    this.notifyListeners();
  }
}
