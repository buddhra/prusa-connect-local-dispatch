import { describe, expect, it } from 'vitest';

import { type Job, KEPT_JOBS, readJobs, statusOf, withJob } from './jobs';

const copy = { deviceId: 'd', printer: '401', entryId: 'e' };

describe('what a copy is doing', () => {
  it('reads the state of its queue entry', () => {
    expect(statusOf(copy, { id: 'e', state: 'waiting' })).toBe('waiting');
    expect(statusOf(copy, { id: 'e', state: 'sending' })).toBe('sending');
    expect(statusOf(copy, { id: 'e', state: 'printing' })).toBe('printing');
    expect(
      statusOf(copy, { id: 'e', state: 'ended', outcome: 'finished' }),
    ).toBe('done');
    expect(
      statusOf(copy, { id: 'e', state: 'ended', outcome: 'cancelled' }),
    ).toBe('failed');
  });

  it('calls a file the printer no longer holds blocked, not waiting', () => {
    expect(
      statusOf(copy, { id: 'e', state: 'waiting', note: 'send_failed' }),
    ).toBe('blocked');
  });

  it('keeps a file waiting for a busy printer as waiting', () => {
    expect(
      statusOf(copy, { id: 'e', state: 'waiting', note: 'printer_not_free' }),
    ).toBe('waiting');
  });

  it('tells a refused copy from one that left the queue', () => {
    expect(
      statusOf({ deviceId: 'd', printer: '401', refusal: 'X' }, undefined),
    ).toBe('refused');
    expect(statusOf(copy, undefined)).toBe('gone');
  });
});

describe('the stored jobs', () => {
  const job = (id: string): Job => ({
    id,
    sentAt: '2026-12-02T00:00:00.000Z',
    path: 'usb/a.bgcode',
    name: 'a.bgcode',
    size: 1,
    quantity: 1,
    copies: [copy],
  });

  it('survives a value that is not its own', () => {
    expect(readJobs(undefined)).toEqual([]);
    expect(readJobs('not json')).toEqual([]);
    expect(readJobs('{"a":1}')).toEqual([]);
    expect(readJobs(JSON.stringify([job('1'), { id: 2 }]))).toEqual([job('1')]);
  });

  it('keeps the newest first, replaces a job in place and forgets the oldest', () => {
    let jobs: Job[] = [];
    for (let index = 0; index < KEPT_JOBS + 5; index += 1) {
      jobs = withJob(jobs, job(String(index)));
    }

    expect(jobs).toHaveLength(KEPT_JOBS);
    expect(jobs[0]?.id).toBe(String(KEPT_JOBS + 4));
    expect(withJob(jobs, job('20'))).toHaveLength(KEPT_JOBS);
  });
});
