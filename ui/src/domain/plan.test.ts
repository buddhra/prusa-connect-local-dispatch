import { describe, expect, it } from 'vitest';

import { type Candidate, makePlan, refusalOf } from './plan';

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
