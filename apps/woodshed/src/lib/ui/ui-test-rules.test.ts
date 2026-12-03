// #175 (#78/AK1, #78/AK2, #95/AK3 in the new stack): the Playwright tests (e2e/*.spec.ts) wait for a state
// (expect.poll, until, toBeVisible …), never for a fixed time.
import { describe, expect, it } from 'vitest';

const specs = import.meta.glob<string>('../../../e2e/*.{spec.ts,ts}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('#175 rules of the UI tests', () => {
  it('#78/AK2, #95/AK3 no fixed waiting time in the Playwright tests', () => {
    expect(Object.keys(specs).length).toBeGreaterThan(3);
    const waits = Object.entries(specs).filter(([, src]) => /waitForTimeout|setTimeout\(|sleep\(/.test(src));
    expect(waits.map(([f]) => f)).toEqual([]);
  });
});
