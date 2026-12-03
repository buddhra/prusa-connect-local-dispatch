import { describe, expect, it } from 'vitest';

import { type Candidate, makePlan, refusalOf } from './plan';
import { type Layout, placeOf } from './rack';

const candidate = (name: string, more: Partial<Candidate> = {}): Candidate => ({
  deviceId: `id-${name}`,
  name,
  model: 'MK4S',
  tags: [],
  connected: true,
  state: 'IDLE',
  free: true,
  ready: true,
  errors: [],
  materials: [],
  wanted: undefined,
  mayChange: true,
  queued: 0,
  loadSeconds: 0,
  hasWaiting: false,
  file: 'present',
  ...more,
});

describe('who may get a copy', () => {
  it.each([
    [{ tags: ['Farm Off'] }, 'excluded'],
    [{ connected: false }, 'offline'],
    [{ file: 'missing' as const }, 'file_missing'],
    [{ model: 'XL', file: 'missing' as const }, 'file_missing'],
    [{ model: 'XL' }, 'other_type'],
    [{ file: 'differs' as const }, 'file_differs'],
    [{ file: 'unknown' as const }, 'file_unknown'],
    [{ errors: ['awaiting_operator'] }, 'blocked'],
    [{ state: 'ATTENTION' }, 'blocked'],
    [{ mayChange: false }, 'no_permission'],
    [{ hasWaiting: true }, 'has_waiting'],
    [{ hasWaiting: true, file: 'unknown' as const }, 'has_waiting'],
    [{ wanted: 'PETG', materials: ['PLA'] }, 'other_filament'],
    [{ wanted: 'PETG', materials: ['PLA'], ready: false }, 'other_filament'],
    [{ ready: false }, 'not_ready'],
    [{ state: 'PRINTING', free: false }, 'not_ready'],
    [{ queued: 1 }, 'not_ready'],
    [{ ready: false, file: 'unknown' as const }, 'not_ready'],
  ])('refuses %j as %s', (more, reason) => {
    expect(refusalOf(candidate('401', more), 'MK4S')).toBe(reason);
  });

  it('takes a printer that is ready, free and has nothing queued', () => {
    expect(refusalOf(candidate('401'), 'MK4S')).toBeUndefined();
    // The right filament, or none reported, does not stand in the way.
    expect(
      refusalOf(
        candidate('401', { wanted: 'PETG', materials: ['PETG'] }),
        'MK4S',
      ),
    ).toBeUndefined();
    expect(
      refusalOf(candidate('401', { wanted: 'PETG', materials: [] }), 'MK4S'),
    ).toBeUndefined();
  });
});

describe('the plan', () => {
  it('chooses ready printers by name and leaves the rest to wait', () => {
    const plan = makePlan(
      [
        candidate('410', { queued: 2, loadSeconds: 9000 }),
        candidate('403', { state: 'PRINTING', free: false, loadSeconds: 600 }),
        candidate('402'),
        candidate('401'),
        candidate('405', { ready: false }),
        candidate('404'),
      ],
      'MK4S',
      2,
    );

    expect(plan.chosen.map((chosen) => chosen.name)).toEqual(['401', '402']);
    expect(plan.spare.map((spare) => spare.name)).toEqual(['404']);
    expect(plan.refused.map((row) => [row.candidate.name, row.reason])).toEqual(
      [
        ['403', 'not_ready'],
        ['405', 'not_ready'],
        ['410', 'not_ready'],
      ],
    );
    expect(plan.shortfall).toBe(0);
  });

  it('never gives one printer two copies and reports the shortfall', () => {
    const plan = makePlan(
      [candidate('401'), candidate('402', { file: 'missing' })],
      'MK4S',
      5,
    );

    expect(plan.chosen.map((chosen) => chosen.name)).toEqual(['401']);
    expect(plan.shortfall).toBe(4);
    expect(plan.refused.map((row) => [row.candidate.name, row.reason])).toEqual(
      [['402', 'file_missing']],
    );
  });

  it('leaves out a printer the caller names', () => {
    const plan = makePlan([candidate('401'), candidate('402')], 'MK4S', 2, [
      'id-401',
    ]);

    expect(plan.chosen.map((chosen) => chosen.name)).toEqual(['402']);
    expect(plan.refused).toEqual([]);
  });
});

describe('printers that stand together', () => {
  const racked = (place: string): Candidate =>
    candidate(place, { tags: [`rack: ${place}`] });
  const at = (id: string) => {
    const place = placeOf([`rack: ${id}`]);
    if (place === undefined) throw new Error('no place');

    return place;
  };
  // The window is between H and I. One side runs H to F, the other I to K.
  const layout: Layout = {
    sides: [
      ['H', 'G', 'F'],
      ['I', 'J', 'K'],
    ],
    shelfSize: 3,
  };
  const names = (plan: { chosen: readonly Candidate[] }): string[] =>
    plan.chosen.map((chosen) => chosen.name);
  const room = ['F1', 'G1', 'G2', 'H1', 'H2', 'I1', 'I2', 'J1'].map(racked);

  it('starts a job at the head of a side and stays on that side', () => {
    const plan = makePlan(room, 'MK4S', 4, [], { layout, held: [] });

    expect(names(plan)).toEqual(['H1', 'H2', 'G1', 'G2']);
  });

  it('starts the next job at the head of the other side', () => {
    // The first job took rack H, so the nearest free rack is I.
    const rest = room.filter((each) => !each.name.startsWith('H'));
    const plan = makePlan(rest, 'MK4S', 3, [], { layout, held: [] });

    expect(names(plan)).toEqual(['I1', 'I2', 'J1']);
  });

  it('starts on the side no other job is on, though the first has room', () => {
    // Another job prints on the top shelf of H. H4 is still free.
    const rest = [...room, racked('H4')].filter(
      (each) => each.name !== 'H1' && each.name !== 'H2',
    );
    const plan = makePlan(rest, 'MK4S', 2, [], {
      layout,
      held: [],
      others: [at('H1'), at('H2')],
    });

    expect(names(plan)).toEqual(['I1', 'I2']);
  });

  it('keeps a job on the side it is already on', () => {
    const plan = makePlan(room, 'MK4S', 2, [], { layout, held: [at('J2')] });

    expect(names(plan)).toEqual(['J1', 'I1']);
  });

  it('fills the shelf a job is on before the other shelf of the rack', () => {
    // N4 prints a copy of this job already.
    const rack = ['N1', 'N2', 'N5', 'N6'].map(racked);
    const plan = makePlan(rack, 'MK4S', 3, [], {
      layout: { sides: [['N']], shelfSize: 3 },
      held: [at('N4')],
    });

    expect(names(plan)).toEqual(['N5', 'N6', 'N1']);
  });

  it('takes the fuller shelf of a rack first', () => {
    const rack = ['N1', 'N4', 'N5', 'N6'].map(racked);
    const plan = makePlan(rack, 'MK4S', 3, [], {
      layout: { sides: [['N']], shelfSize: 3 },
      held: [],
    });

    expect(names(plan)).toEqual(['N4', 'N5', 'N6']);
  });

  it('takes a rack no side names after those the sides name', () => {
    const plan = makePlan([racked('A1'), racked('K1')], 'MK4S', 2, [], {
      layout,
      held: [],
    });

    expect(names(plan)).toEqual(['K1', 'A1']);
  });

  it('with no layout, starts with the rack that has the most to give', () => {
    const plan = makePlan(['I1', 'A1', 'A2'].map(racked), 'MK4S', 2);

    expect(names(plan)).toEqual(['A1', 'A2']);
  });

  it('takes a printer with no rack after every rack', () => {
    const plan = makePlan([candidate('100'), racked('H2')], 'MK4S', 2);

    expect(names(plan)).toEqual(['H2', '100']);
  });
});
