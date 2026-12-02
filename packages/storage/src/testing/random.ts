// Seeded random numbers for the random tests (mulberry32). The sequence differs from `Random(seed)` of Dart; the
// properties checked are the same.
export class Random {
  #state: number;

  constructor(seed: number) {
    this.#state = seed >>> 0;
  }

  /** A number in [0, 1). */
  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** An integer in [0, max). */
  nextInt(max: number): number {
    return Math.floor(this.next() * max);
  }

  nextBool(): boolean {
    return this.next() < 0.5;
  }
}
