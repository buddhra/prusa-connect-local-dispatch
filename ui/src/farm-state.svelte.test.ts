import { describe, expect, it } from 'vitest';

import { FarmState } from './farm-state.svelte';
import { fakeFarm, type FakePrinter, memoryStore, printer } from './test/fakes';

const FILE = 'usb/1-Assemblies/2-Rivian/Bracket_MK3.2_1h25m.bgcode';
const WAITS = { pauseMs: 0, tries: 1 };

const home = (): FakePrinter[] => [
  printer('MK4S1', 'MK4S', { [FILE]: 4096 }),
  printer('MK4S2', 'MK4S', { [FILE]: 4096 }),
  printer('XL', 'XL', { 'usb/1-Assemblies/other_2h.bgcode': 10 }),
];

const opened = async (printers: FakePrinter[]) => {
  const farm = fakeFarm(printers);
  const state = new FarmState({
    fleet: farm.fleet,
    queues: farm.queues,
    store: memoryStore(),
    waits: WAITS,
    now: () => '2026-12-02T10:00:00.000Z',
    newId: () => 'job-1',
  });
  await state.load();
  await state.setModel('MK4S');
  await state.open('usb/1-Assemblies/2-Rivian');

  return { farm, state };
};

describe('send to farm', () => {
  it('shows the tree of one printer type, with who holds each file', async () => {
    const { state } = await opened(home());

    expect(state.models).toEqual([
      { model: 'MK4S', count: 2 },
      { model: 'XL', count: 1 },
    ]);
    expect(state.tree?.files).toEqual([
      {
        path: FILE,
        name: 'Bracket_MK3.2_1h25m.bgcode',
        size: 4096,
        estimatedSeconds: 5100,
        holders: ['id-MK4S1', 'id-MK4S2'],
      },
    ]);
  });

  it('queues one copy on each of the two printers that hold the file', async () => {
    const { farm, state } = await opened(home());
    const file = state.tree?.files[0];
    expect(file).toBeDefined();
    if (file === undefined) return;

    state.pick(file);
    state.quantity = 2;
    await state.preview();

    // The preview queues nothing.
    expect(farm.added).toEqual([]);
    const planned = state.plan.chosen.map((chosen) => chosen.name);
    expect(planned).toEqual(['MK4S1', 'MK4S2']);
    expect(
      state.plan.refused.map((row) => [row.candidate.name, row.reason]),
    ).toEqual([['XL', 'file_missing']]);

    await state.confirm();

    // What was queued is the preview, printer for printer.
    expect(farm.added.map((add) => add.printer)).toEqual(planned);
    expect(farm.added.every((add) => add.path === FILE)).toBe(true);
    expect(farm.printers[2]?.entries ?? []).toEqual([]);
    expect(state.step).toBe('sent');
    expect(state.job?.copies.map((copy) => copy.entryId)).toEqual([
      'entry-1',
      'entry-2',
    ]);
    expect(state.jobs).toHaveLength(1);
  });

  it('sends only requests that read, add to a queue or remove from one', async () => {
    const { farm, state } = await opened(home());
    const file = state.tree?.files[0];
    if (file === undefined) return;
    state.pick(file);
    state.quantity = 2;
    await state.preview();
    await state.confirm();

    const kinds = new Set(farm.calls.map((call) => call.split(' ')[0]));
    expect([...kinds].sort()).toEqual(['add', 'board', 'list', 'printers']);
  });

  it('shows a refusal for one printer and still queues the others', async () => {
    const printers = home();
    if (printers[0] !== undefined) {
      printers[0].refuseAdd = 'simple-queue/QUEUE_FULL';
    }
    const { farm, state } = await opened(printers);
    const file = state.tree?.files[0];
    if (file === undefined) return;
    state.pick(file);
    state.quantity = 2;
    await state.preview();
    await state.confirm();

    expect(farm.added.map((add) => add.printer)).toEqual(['MK4S2']);
    expect(state.job?.copies).toEqual([
      {
        deviceId: 'id-MK4S1',
        printer: 'MK4S1',
        refusal: 'simple-queue/QUEUE_FULL',
      },
      { deviceId: 'id-MK4S2', printer: 'MK4S2', entryId: 'entry-1' },
    ]);
    expect(state.unsent).toBe(1);
  });

  it('plans a refused copy on another printer, never on one that has its copy', async () => {
    const printers = [
      ...home(),
      printer(
        'MK4S3',
        'MK4S',
        { [FILE]: 4096 },
        { state: 'PRINTING', free: false },
      ),
    ];
    if (printers[0] !== undefined) {
      printers[0].refuseAdd = 'simple-queue/QUEUE_FULL';
    }
    const { farm, state } = await opened(printers);
    const file = state.tree?.files[0];
    if (file === undefined) return;
    state.pick(file);
    state.quantity = 2;
    await state.preview();
    await state.confirm();
    await state.fillRest();

    expect(state.step).toBe('preview');
    expect(state.plan.chosen.map((chosen) => chosen.name)).toEqual(['MK4S3']);

    await state.confirm();

    expect(farm.added.map((add) => add.printer)).toEqual(['MK4S2', 'MK4S3']);
    expect(state.job?.quantity).toBe(2);
    expect(state.unsent).toBe(0);
    expect(state.jobs).toHaveLength(1);
  });

  it('refuses a printer that holds another file under the same name', async () => {
    const printers = home();
    if (printers[1] !== undefined) {
      printers[1].files = { [FILE]: 5000 };
    }
    const { state } = await opened(printers);

    // Two sizes under one path are two files.
    expect(state.tree?.files.map((file) => file.size)).toEqual([4096, 5000]);
    const file = state.tree?.files[0];
    if (file === undefined) return;
    state.pick(file);
    state.quantity = 2;
    await state.preview();

    expect(state.plan.chosen.map((chosen) => chosen.name)).toEqual(['MK4S1']);
    expect(state.plan.shortfall).toBe(1);
    expect(
      state.plan.refused.map((row) => [row.candidate.name, row.reason]),
    ).toContainEqual(['MK4S2', 'file_differs']);
  });

  it('keeps a printer tagged farm off out of the tree and the plan', async () => {
    const printers = home();
    if (printers[1] !== undefined) {
      printers[1] = { ...printers[1], tags: ['farm off'] };
    }
    const { state } = await opened(printers);
    const file = state.tree?.files[0];
    if (file === undefined) return;

    expect(file.holders).toEqual(['id-MK4S1']);
    state.pick(file);
    await state.preview();
    expect(
      state.plan.refused.map((row) => [row.candidate.name, row.reason]),
    ).toContainEqual(['MK4S2', 'excluded']);
  });

  it('reads what each copy is doing and removes a waiting one', async () => {
    const { farm, state } = await opened(home());
    const file = state.tree?.files[0];
    if (file === undefined) return;
    state.pick(file);
    state.quantity = 2;
    await state.preview();
    await state.confirm();

    expect(state.entries.get('entry-1')?.state).toBe('waiting');

    const first = state.job?.copies[0];
    if (first === undefined) return;
    await state.removeCopy(first);

    expect(farm.printers[0]?.entries).toEqual([]);
    expect(state.entries.has('entry-1')).toBe(false);
  });

  it('waits for the stored jobs before it shows or writes any', async () => {
    const farm = fakeFarm(home());
    const held = memoryStore();
    let answered = false;
    const earlier = {
      id: 'job-0',
      sentAt: '2026-12-01T10:00:00.000Z',
      path: FILE,
      name: 'Bracket_MK3.2_1h25m.bgcode',
      size: 4096,
      quantity: 1,
      copies: [{ deviceId: 'id-MK4S1', printer: 'MK4S1', entryId: 'entry-0' }],
    };
    const state = new FarmState({
      fleet: farm.fleet,
      queues: farm.queues,
      store: {
        get: (key) => (answered ? held.get(key) : undefined),
        set: (key, value) => {
          held.set(key, value);
        },
        ready: () => {
          held.set('jobs', JSON.stringify([earlier]));
          answered = true;

          return Promise.resolve();
        },
      },
      waits: WAITS,
    });

    await state.load();

    expect(state.jobs.map((job) => job.id)).toEqual(['job-0']);
  });
});
