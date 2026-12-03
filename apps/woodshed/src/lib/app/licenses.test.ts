// #179 (#27/AK4, #119/AK1, #119/AK2): the licence list of «About Woodshed Player».
import { describe, expect, it } from 'vitest';
import { licenses } from './licenses.ts';

describe('#179 licences of the app', () => {
  it('#27/AK4 both fonts with the full text of the SIL Open Font License', () => {
    const byName = new Map(licenses(false).map((e) => [e.name, e.text]));
    for (const font of ['Inter', 'JetBrains Mono']) {
      expect(byName.get(font), font).toContain('SIL OPEN FONT LICENSE Version 1.1');
    }
    expect(byName.get('Inter')).toContain('The Inter Project Authors');
    expect(byName.get('JetBrains Mono')).toContain('The JetBrains Mono Project Authors');
  });

  it('#119/AK1 #119/AK2 the app and every library of the engine, on every platform; LAME only with the export', () => {
    const names = (withLame: boolean) => licenses(withLame).map((e) => e.name);
    const engine = ['miniaudio', 'Signalsmith Stretch', 'Signalsmith Linear', 'libFLAC'];
    expect(names(false)).toEqual(['Woodshed Player', 'Inter', 'JetBrains Mono', ...engine]);
    expect(names(true)).toEqual(['Woodshed Player', 'Inter', 'JetBrains Mono', ...engine, 'LAME']);
    const text = new Map(licenses(true).map((e) => [e.name, e.text]));
    expect(text.get('Woodshed Player')).toContain('MIT License');
    expect(text.get('libFLAC')).toContain('Xiph.Org');
    expect(text.get('LAME')).toContain('GNU');
  });
});
