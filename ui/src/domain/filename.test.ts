import { describe, expect, it } from 'vitest';

import { byName, durationText, secondsInName, versionInName } from './filename';

describe('a production file name', () => {
  it('gives the print time it ends with', () => {
    expect(secondsInName('Bracket_MK3.2_0.4n_1h25m.bgcode')).toBe(5100);
    expect(secondsInName('Clip_45m.bgcode')).toBe(2700);
    expect(secondsInName('Tray_1d2h3m.bgcode')).toBe(93_780);
    expect(secondsInName('Tray_2h.gcode')).toBe(7200);
  });

  it('gives no time when the name has none', () => {
    expect(secondsInName('tangle.bgcode')).toBeUndefined();
    expect(secondsInName('part_home.bgcode')).toBeUndefined();
  });

  it('gives the version and never the printer model', () => {
    expect(versionInName('Bracket_MK3.2_1h25m.bgcode')).toBe('MK3.2');
    expect(versionInName('Bracket_MK4S_1h25m.bgcode')).toBeUndefined();
    expect(versionInName('tangle.bgcode')).toBeUndefined();
  });

  it('writes a duration the way a person reads it', () => {
    expect(durationText(5100)).toBe('1h 25m');
    expect(durationText(2700)).toBe('45m');
    expect(durationText(93_780)).toBe('1d 2h');
    expect(durationText(0)).toBe('0m');
  });

  it('orders printer ids by their number', () => {
    expect(['XL10', 'XL2', '401', 'XL01'].sort(byName)).toEqual([
      '401',
      'XL01',
      'XL2',
      'XL10',
    ]);
  });
});
