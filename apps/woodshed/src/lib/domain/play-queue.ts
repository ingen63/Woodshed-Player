// Playing a list from start to end (#114/AK5), ported from app/lib/player/play_queue.dart (#173, M6): which entry
// plays and which follows. #115: the list is a playlist or a folder; shuffle plays each row once per pass in a random
// order, repeat goes on with the list or the track, and «Next» and «Previous» move by hand through the same order.
import type { RandomSource } from '@woodshed/storage';

/** #115/AK8: repeat off, the list, or the track (in this order on each tap). */
export type Repeat = 'off' | 'list' | 'track';

const repeatModes: readonly Repeat[] = ['off', 'list', 'track'];

/** The mode after `r` on a tap: off → list → track → off. */
export function followingRepeat(r: Repeat): Repeat {
  return repeatModes[(repeatModes.indexOf(r) + 1) % repeatModes.length] as Repeat;
}

/** `Random()` of Dart where no random source is given. */
const anyRandom: RandomSource = { nextInt: (max) => Math.floor(Math.random() * max) };

/** `List.shuffle` of Dart: the same swaps for the same random numbers. */
function shuffle<T>(list: T[], random: RandomSource): void {
  for (let length = list.length; length > 1;) {
    const pos = random.nextInt(length);
    length -= 1;
    const tmp = list[length] as T;
    list[length] = list[pos] as T;
    list[pos] = tmp;
  }
}

/** Position in a list being played: `index` is the row now loaded, in `Library.playlistTracks` for a playlist or in
 *  `Library.sortedTracksIn` for a folder. */
export class PlayQueue {
  private constructor(
    readonly playlistId: string | null,
    readonly folderId: string | null,
    readonly index: number,
    /** #115/AK10: the rows of this pass in their shuffled order; empty without shuffle. */
    readonly order: readonly number[],
  ) {}

  /** A playlist (#114). */
  static playlist(playlistId: string, index: number, o: { order?: readonly number[] } = {}): PlayQueue {
    return new PlayQueue(playlistId, null, index, o.order ?? []);
  }

  /** #115/AK9: the tracks of a folder; `folderId` null is the section without a folder. */
  static folder(folderId: string | null, index: number, o: { order?: readonly number[] } = {}): PlayQueue {
    return new PlayQueue(null, folderId, index, o.order ?? []);
  }

  get isPlaylist(): boolean {
    return this.playlistId !== null;
  }

  get shuffled(): boolean {
    return this.order.length > 0;
  }

  /** The same list at row `index`, in `order` (or without shuffle). */
  at(index: number, o: { order?: readonly number[] } = {}): PlayQueue {
    return new PlayQueue(this.playlistId, this.folderId, index, o.order ?? []);
  }

  /** #115/AK10: shuffle switched on: this row first, then the others of the `length` rows in a random order. */
  shuffle(length: number, random: RandomSource): PlayQueue {
    return this.at(this.index, { order: PlayQueue.#pass(length, random, { first: this.index }) });
  }

  /** Shuffle switched off: the list goes on in its own order after this row. */
  unshuffle(): PlayQueue {
    return this.at(this.index);
  }

  /** A random order of the rows `0..length-1`; `first` (if a row) leads, `notFirst` does not lead if there is another
   *  row to start with (a new pass does not start with the row just played). */
  static #pass(length: number, random: RandomSource, o: { first?: number; notFirst?: number }): number[] {
    const rest: number[] = [];
    for (let i = 0; i < length; i++) if (i !== o.first) rest.push(i);
    shuffle(rest, random);
    if (rest.length > 1 && rest[0] === o.notFirst) {
      const lead = rest.shift() as number;
      rest.splice(1 + random.nextInt(rest.length), 0, lead);
    }
    // `undefined < length` is false, as `first != null && first < length` in Dart
    return (o.first as number) < length ? [o.first as number, ...rest] : rest;
  }

  /** The order of this pass for a list of `length` rows; a list that changed meanwhile gets a new pass that begins
   *  with this row. */
  #orderFor(length: number, random: RandomSource): readonly number[] {
    return this.order.length === length && this.order.includes(this.index)
      ? this.order
      : PlayQueue.#pass(length, random, { first: this.index });
  }

  /** The queue at the row after this one in a list of `length` rows; null where playback ends (#114/AK5). `manual` is
   *  «Next» by hand, which never repeats the track. Repeat «track» plays the same row again at the end of the track;
   *  repeat «list» starts over after the last row, with shuffle in a new order. */
  next(length: number, o: { repeat?: Repeat; manual?: boolean; random?: RandomSource } = {}): PlayQueue | null {
    const repeat = o.repeat ?? 'off';
    if (this.index >= length) return null;
    if (repeat === 'track' && o.manual !== true) return this;
    const again = repeat !== 'off';
    if (!this.shuffled) {
      if (this.index + 1 < length) return this.at(this.index + 1);
      return again ? this.at(0) : null;
    }
    const r = o.random ?? anyRandom;
    const order = this.#orderFor(length, r);
    const pos = order.indexOf(this.index);
    if (pos + 1 < order.length) return this.at(order[pos + 1] as number, { order });
    if (!again) return null;
    const pass = PlayQueue.#pass(length, r, { notFirst: this.index });
    return this.at(pass[0] as number, { order: pass });
  }

  /** #115/AK9: the row before this one, in the shuffled order with shuffle; null at the first row unless the list
   *  repeats (then the last row). */
  previous(length: number, o: { repeat?: Repeat; random?: RandomSource } = {}): PlayQueue | null {
    if (this.index >= length) return null;
    const again = (o.repeat ?? 'off') !== 'off';
    if (!this.shuffled) {
      if (this.index > 0) return this.at(this.index - 1);
      return again ? this.at(length - 1) : null;
    }
    const order = this.#orderFor(length, o.random ?? anyRandom);
    const pos = order.indexOf(this.index);
    if (pos > 0) return this.at(order[pos - 1] as number, { order });
    return again ? this.at(order.at(-1) as number, { order }) : null;
  }

  equals(other: unknown): boolean {
    return (
      other instanceof PlayQueue &&
      other.playlistId === this.playlistId &&
      other.folderId === this.folderId &&
      other.index === this.index &&
      other.order.length === this.order.length &&
      other.order.every((v, i) => v === this.order[i])
    );
  }

  toString(): string {
    const order = this.shuffled ? `, [${this.order.join(', ')}]` : '';
    return this.isPlaylist
      ? `PlayQueue(${this.playlistId}, ${this.index}${order})`
      : `PlayQueue.folder(${this.folderId}, ${this.index}${order})`;
  }
}
