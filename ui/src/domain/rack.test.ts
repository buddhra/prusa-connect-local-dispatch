import { describe, expect, it } from 'vitest';

import {
  isRackTag,
  type Layout,
  placeOf,
  rackTurn,
  shelfOf,
  sideOf,
} from './rack';

const ROOM: Layout = {
  sides: [
    ['H', 'G', 'F'],
    ['I', 'J', 'K'],
  ],
  shelfSize: 3,
};

describe('where a printer stands', () => {
  it('reads the rack and the place from the rack tag', () => {
    expect(placeOf(['petg', 'rack: H4'])).toEqual({
      rack: 'H',
      id: 'H4',
      number: 4,
    });
    expect(placeOf(['Rack:O6'])?.rack).toBe('O');
  });

  it('takes a tag with no number, or only a number, as the rack alone', () => {
    expect(placeOf(['rack: north'])).toEqual({
      rack: 'north',
      id: 'north',
      number: undefined,
    });
    expect(placeOf(['rack: 12'])?.rack).toBe('12');
  });

  it('knows no place without the tag', () => {
    expect(placeOf(['racket', 'farm off'])).toBeUndefined();
    expect(isRackTag('rack: A1')).toBe(true);
    expect(isRackTag('rack')).toBe(false);
  });

  it('knows the side of a rack and its turn on that side', () => {
    expect(sideOf('g', ROOM)).toBe(0);
    expect(sideOf('K', ROOM)).toBe(1);
    expect(sideOf('A', ROOM)).toBeUndefined();
    expect(rackTurn('K', ROOM)).toBe(2);
  });

  it('counts the shelves from the places', () => {
    const shelf = (id: string): number => {
      const place = placeOf([`rack: ${id}`]);
      if (place === undefined) throw new Error('no place');

      return shelfOf(place, ROOM);
    };

    expect([shelf('N1'), shelf('N3'), shelf('N4'), shelf('N6')]).toEqual([
      1, 1, 2, 2,
    ]);
    expect(
      shelfOf({ rack: 'N', id: 'N4', number: 4 }, { ...ROOM, shelfSize: 0 }),
    ).toBe(0);
  });
});
