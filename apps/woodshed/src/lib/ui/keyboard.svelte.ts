// #175 (#148): shortcut badges and the shortcut overview only with a keyboard, as KeyboardPresence of style.dart:
// always on desktop platforms; on iPhone, iPad and Android once a hardware key was pressed.
import type { PlatformKind } from '@woodshed/ui-kit';
import { isTouchPlatform } from './ui-platform.ts';

export class KeyboardPresence {
  // Stryker disable next-line BooleanLiteral: the constructor sets it
  #seen = $state(false);
  readonly #platform: PlatformKind;

  constructor(platform: PlatformKind, seen = false) {
    this.#platform = platform;
    this.#seen = seen;
  }

  /** A key was pressed (on touch devices: a hardware keyboard is attached). */
  keyPressed(): void {
    this.#seen = true;
  }

  get available(): boolean {
    return !isTouchPlatform(this.#platform) || this.#seen;
  }
}
