// #122: several tracks of the library selected together, as app/lib/app/track_selection.dart: ⌘/Ctrl-click toggles
// one, ⇧-click a range, on touch devices a selection mode with check marks. The view shows it; the library acts on
// `ids`.
import { ChangeNotifier } from '@woodshed/storage';

export class TrackSelection extends ChangeNotifier {
  readonly #ids = new Set<string>();
  #anchor: string | null = null;
  #mode = false;

  /** The selected track IDs in the order they were selected (a copy). */
  get ids(): ReadonlySet<string> {
    return new Set(this.#ids);
  }
  get isEmpty(): boolean {
    return this.#ids.size === 0;
  }
  get length(): number {
    return this.#ids.size;
  }
  contains(id: string): boolean {
    return this.#ids.has(id);
  }
  /** #122/AK2: the selection mode of touch devices (check marks, a tap toggles). */
  get mode(): boolean {
    return this.#mode;
  }
  /** Where a range selection starts: the track clicked last. */
  get anchor(): string | null {
    return this.#anchor;
  }

  /** #122/AK1: ⌘/Ctrl-click adds the track or takes it out. */
  toggle(id: string): void {
    if (!this.#ids.delete(id)) this.#ids.add(id);
    this.#anchor = id;
    this.notifyListeners();
  }

  /** #122/AK1: ⇧-click selects the rows from the anchor to `id` in the list `order`; the tracks chosen before with
   *  ⌘-click stay. Without an anchor (or one no longer listed) it selects `id` only. */
  extend(id: string, order: readonly string[]): void {
    // Stryker disable next-line ConditionalExpression: no order lists null, so indexOf(null) is -1 as well
    const from = this.#anchor === null ? -1 : order.indexOf(this.#anchor);
    const to = order.indexOf(id);
    if (from < 0 || to < 0) {
      this.#ids.add(id);
      this.#anchor = id;
    } else {
      for (const i of order.slice(Math.min(from, to), Math.max(from, to) + 1)) this.#ids.add(i);
    }
    this.notifyListeners();
  }

  /** A plain click: no selection, the track becomes the anchor of the next ⇧-click. */
  click(id: string): void {
    const changed = this.#ids.size > 0 || this.#mode;
    this.#ids.clear();
    this.#mode = false;
    this.#anchor = id;
    if (changed) this.notifyListeners();
  }

  /** #122/AK2: long press or «Select» starts the selection mode, with `id` selected if given. */
  start(id?: string): void {
    this.#mode = true;
    if (id !== undefined) {
      this.#ids.add(id);
      this.#anchor = id;
    }
    this.notifyListeners();
  }

  /** #122/AK6: Escape, a click on an empty area or «Done» ends the selection (and its mode). */
  clear(): void {
    if (this.#ids.size === 0 && !this.#mode) return;
    this.#ids.clear();
    this.#mode = false;
    this.notifyListeners();
  }

  /** Drops tracks no longer in the library (deleted here or on another device). */
  retain(exists: (id: string) => boolean): void {
    const before = this.#ids.size;
    for (const id of [...this.#ids]) if (!exists(id)) this.#ids.delete(id);
    if (this.#ids.size !== before) this.notifyListeners();
  }

  /** #122/AK3: the selected tracks in the order of the list `order`; selected tracks it does not show (e.g. in a
   *  closed folder) follow in the order they were selected. */
  inOrder(order: readonly string[]): string[] {
    const shown = new Set(order);
    return [...order.filter((id) => this.#ids.has(id)), ...[...this.#ids].filter((id) => !shown.has(id))];
  }
}
