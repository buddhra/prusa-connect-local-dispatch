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
  ready: false,
  errors: [],
  mayChange: true,
  queued: 0,
  maxWaiting: 30,
  loadSeconds: 0,
  alreadyQueued: false,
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
    [{ alreadyQueued: true }, 'already_queued'],
    [{ queued: 30 }, 'queue_full'],
  ])('refuses %j as %s', (more, reason) => {
    expect(refusalOf(candidate('401', more), 'MK4S')).toBe(reason);
  });

  it('takes a printer that is printing, behind its print', () => {
    expect(
      refusalOf(candidate('401', { state: 'PRINTING', free: false }), 'MK4S'),
    ).toBeUndefined();
  });
});

describe('the plan', () => {
  it('puts idle printers first, then the least work, then the name', () => {
    const plan = makePlan(
      [
        candidate('410', { queued: 2, loadSeconds: 9000 }),
        candidate('403', { state: 'PRINTING', free: false, loadSeconds: 600 }),
        candidate('402'),
        candidate('401'),
        candidate('405', { queued: 1, loadSeconds: 3000 }),
      ],
      'MK4S',
      4,
    );

    expect(plan.chosen.map((chosen) => chosen.name)).toEqual([
      '401',
      '402',
      '403',
      '405',
    ]);
    expect(plan.spare.map((spare) => spare.name)).toEqual(['410']);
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

  it('leaves out a printer that already has its copy', () => {
    const plan = makePlan([candidate('401'), candidate('402')], 'MK4S', 2, [
      'id-401',
    ]);

    expect(plan.chosen.map((chosen) => chosen.name)).toEqual(['402']);
    expect(plan.refused).toEqual([]);
  });
});
