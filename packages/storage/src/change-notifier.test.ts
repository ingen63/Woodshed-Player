// #173: the `ChangeNotifier` of Flutter for the ported models (Library, Player, Metronome), as the models rely on it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChangeNotifier } from './change-notifier.ts';

class Model extends ChangeNotifier {}

const original = ChangeNotifier.onError;
afterEach(() => {
  ChangeNotifier.onError = original;
  vi.restoreAllMocks();
});

describe('#173 ChangeNotifier', () => {
  it('calls the listeners in the order they were added, each time', () => {
    const m = new Model();
    const calls: string[] = [];
    m.addListener(() => calls.push('a'));
    m.addListener(() => calls.push('b'));
    m.notifyListeners();
    m.notifyListeners();
    expect(calls).toEqual(['a', 'b', 'a', 'b']);
  });

  it('a new notifier reports nothing when notifying', () => {
    const errors: unknown[] = [];
    ChangeNotifier.onError = (e) => errors.push(e);
    new Model().notifyListeners();
    expect(errors).toEqual([]);
  });

  it('removeListener removes one listener; an unknown one changes nothing', () => {
    const m = new Model();
    const calls: string[] = [];
    const a = () => calls.push('a');
    const b = () => calls.push('b');
    expect(m.hasListeners).toBe(false);
    m.addListener(a);
    m.addListener(b);
    expect(m.hasListeners).toBe(true);
    m.removeListener(() => {});
    m.removeListener(a);
    m.notifyListeners();
    expect(calls).toEqual(['b']);
    m.removeListener(b);
    expect(m.hasListeners).toBe(false);
    m.notifyListeners();
    expect(calls).toEqual(['b']);
  });

  it('the first listener can be removed while others stay', () => {
    const m = new Model();
    const calls: string[] = [];
    const a = () => calls.push('a');
    m.addListener(a);
    m.addListener(() => calls.push('b'));
    m.removeListener(a);
    m.notifyListeners();
    expect(calls).toEqual(['b']);
  });

  it('a listener removed while notifying is not called any more; one added meanwhile only next time', () => {
    const m = new Model();
    const calls: string[] = [];
    const late = () => calls.push('late');
    const b = () => calls.push('b');
    m.addListener(() => {
      calls.push('a');
      m.removeListener(b);
      m.addListener(late);
    });
    m.addListener(b);
    m.notifyListeners();
    expect(calls).toEqual(['a']);
  });

  it('an error of a listener does not stop the others and is reported', () => {
    const errors: unknown[] = [];
    ChangeNotifier.onError = (e) => errors.push(e);
    const m = new Model();
    const calls: string[] = [];
    const boom = new Error('boom');
    m.addListener(() => {
      throw boom;
    });
    m.addListener(() => calls.push('b'));
    m.notifyListeners();
    expect(calls).toEqual(['b']);
    expect(errors).toEqual([boom]);
  });

  it('errors go to the console by default', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    ChangeNotifier.onError(new Error('x'));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('after dispose nothing is called and no listener can be added', () => {
    const errors: unknown[] = [];
    ChangeNotifier.onError = (e) => errors.push(e);
    const m = new Model();
    let calls = 0;
    m.addListener(() => calls++);
    m.dispose();
    m.notifyListeners();
    expect(calls).toBe(0);
    expect(errors).toEqual([]);
    expect(m.hasListeners).toBe(false);
    expect(() => m.addListener(() => {})).toThrow('A Model was used after being disposed.');
  });
});
