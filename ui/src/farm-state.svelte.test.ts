import { describe, expect, it } from 'vitest';

import { REFUSAL_REST_MS } from './data/dispatch';
import { type Layout, NO_LAYOUT } from './domain/rack';
import { FarmState } from './farm-state.svelte';
import { fakeFarm, type FakePrinter, fakeShared, printer } from './test/fakes';

const FILE = 'usb/1-Assemblies/2-Rivian/Bracket_MK3.2_1h25m.bgcode';
const WAITS = { pauseMs: 0, tries: 1 };

const home = (): FakePrinter[] => [
  printer('MK4S1', 'MK4S', { [FILE]: 4096 }),
  printer('MK4S2', 'MK4S', { [FILE]: 4096 }),
  printer('XL', 'XL', { 'usb/1-Assemblies/other_2h.bgcode': 10 }),
];

const opened = async (printers: FakePrinter[], layout: Layout = NO_LAYOUT) => {
  const farm = fakeFarm(printers);
  let clock = 1_800_000_000_000;
  const shared = fakeShared(() => clock);
  shared.layout = layout;
  const options = {
    fleet: farm.fleet,
    queues: farm.queues,
    shared,
    waits: WAITS,
    now: () => clock,
  };
  const state = new FarmState(options);
  await state.load();
  await state.setModel('MK4S');
  await state.open('usb/1-Assemblies/2-Rivian');

  return {
    farm,
    shared,
    state,
    /** A second person's page on the same farm and the same queue. */
    another: () => new FarmState(options),
    later: (ms: number) => {
      clock += ms;
    },
  };
};

/** Asks for copies of the first file and adds the job. */
const send = async (state: FarmState, quantity: number): Promise<void> => {
  const file = state.shown.files[0];
  if (file === undefined) {
    throw new Error('the folder holds no file');
  }

  await state.pick(file);
  state.setPicked(quantity);
  await state.dispatch();
};

const placed = (state: FarmState, at = 0): [string, string][] =>
  (state.shared.jobs[at]?.copies ?? []).map((copy) => [
    copy.printer,
    copy.state,
  ]);

describe('adding a job', () => {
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
    if (file === undefined) throw new Error('no file');

    state.setWanted(file, 2);
    await state.preview();

    // The preview queues nothing and adds no job.
    expect(farm.added).toEqual([]);
    expect(state.shared.jobs).toEqual([]);
    const plan = state.plans[0]?.plan;
    const planned = (plan?.chosen ?? []).map((chosen) => chosen.name);
    expect(planned).toEqual(['MK4S1', 'MK4S2']);
    expect(
      (plan?.refused ?? []).map((row) => [row.candidate.name, row.reason]),
    ).toEqual([['XL', 'file_missing']]);

    await state.submit();

    // What was queued is the preview, printer for printer.
    expect(farm.added.map((add) => add.printer)).toEqual(planned);
    expect(farm.added.every((add) => add.path === FILE)).toBe(true);
    expect(farm.printers[2]?.entries ?? []).toEqual([]);
    expect(placed(state)).toEqual([
      ['MK4S1', 'queued'],
      ['MK4S2', 'queued'],
    ]);
    expect(state.shared.jobs[0]?.remaining).toBe(0);
    expect(state.basket).toEqual([]);
    expect(state.submitted).toEqual({
      jobs: 1,
      name: 'Bracket_MK3.2_1h25m.bgcode',
      quantity: 2,
      sent: 2,
    });
  });

  it('counts what is wanted with steps, and never below nothing', async () => {
    const { state } = await opened(home());
    const file = state.tree?.files[0];
    if (file === undefined) throw new Error('no file');

    state.bump(file, 6);
    state.bump(file, 3);
    state.bump(file, -1);
    expect(state.wantedOf(file)).toBe(8);
    expect(state.total).toBe(8);

    state.bump(file, -6);
    state.bump(file, -6);
    expect(state.wantedOf(file)).toBe(0);
    expect(state.basket).toEqual([]);

    await state.preview();
    expect(state.step).toBe('pick');
  });

  it('plans several files at once, and offers a printer to one of them only', async () => {
    const other = 'usb/1-Assemblies/2-Rivian/Clip_45m.bgcode';
    const printers = home();
    for (const held of printers.slice(0, 2)) {
      held.files = { ...held.files, [other]: 2048 };
    }
    const { farm, state } = await opened(printers);
    const [bracket, clip] = state.tree?.files ?? [];
    if (bracket === undefined || clip === undefined)
      throw new Error('no files');

    state.setWanted(bracket, 1);
    state.setWanted(clip, 2);
    await state.preview();

    expect(farm.added).toEqual([]);
    expect(
      state.plans.map((job) => [
        job.file.name,
        job.plan.chosen.map((chosen) => chosen.name),
        job.plan.shortfall,
      ]),
    ).toEqual([
      ['Bracket_MK3.2_1h25m.bgcode', ['MK4S1'], 0],
      ['Clip_45m.bgcode', ['MK4S2'], 1],
    ]);

    await state.submit();

    expect(farm.added.map((add) => [add.printer, add.path])).toEqual([
      ['MK4S1', FILE],
      ['MK4S2', other],
    ]);
    expect(state.shared.jobs.map((job) => job.remaining)).toEqual([0, 1]);
    expect(state.basket).toEqual([]);
    expect(state.submitted).toEqual({
      jobs: 2,
      name: 'Bracket_MK3.2_1h25m.bgcode',
      quantity: 3,
      sent: 2,
    });
  });

  it('plans and adds one file alone, and keeps what else is wanted', async () => {
    const other = 'usb/1-Assemblies/2-Rivian/Clip_45m.bgcode';
    const printers = home();
    for (const held of printers.slice(0, 2)) {
      held.files = { ...held.files, [other]: 2048 };
    }
    const { farm, state } = await opened(printers);
    const [bracket, clip] = state.tree?.files ?? [];
    if (bracket === undefined || clip === undefined)
      throw new Error('no files');

    state.setWanted(bracket, 1);
    state.setWanted(clip, 2);
    await state.preview(clip);

    expect(state.plans.map((job) => job.file.name)).toEqual([
      'Clip_45m.bgcode',
    ]);

    await state.submit();

    expect(farm.added.map((add) => add.path)).toEqual([other, other]);
    expect(state.shared.jobs.map((job) => job.name)).toEqual([
      'Clip_45m.bgcode',
    ]);
    expect(state.basket.map((item) => [item.file.name, item.quantity])).toEqual(
      [['Bracket_MK3.2_1h25m.bgcode', 1]],
    );
  });

  it('sends only requests that read, add to a queue or remove from one', async () => {
    const { farm, state } = await opened(home());
    await send(state, 2);

    const kinds = new Set(farm.calls.map((call) => call.split(' ')[0]));
    expect([...kinds].sort()).toEqual(['add', 'board', 'list', 'printers']);
  });

  it('refuses a printer that holds another file under the same name', async () => {
    const printers = home();
    if (printers[1] !== undefined) {
      printers[1].files = { [FILE]: 5000 };
    }
    const { farm, state } = await opened(printers);

    // Two sizes under one path are two files.
    expect(state.tree?.files.map((file) => file.size)).toEqual([4096, 5000]);
    await send(state, 2);

    expect(farm.added.map((add) => add.printer)).toEqual(['MK4S1']);
    expect(state.shared.jobs[0]?.remaining).toBe(1);
  });

  it('keeps a printer tagged farm off out of the tree and the plan', async () => {
    const printers = home();
    if (printers[1] !== undefined) {
      printers[1] = { ...printers[1], tags: ['farm off'] };
    }
    const { farm, state } = await opened(printers);

    expect(state.tree?.files[0]?.holders).toEqual(['id-MK4S1']);
    await send(state, 2);
    expect(farm.added.map((add) => add.printer)).toEqual(['MK4S1']);
  });
});

describe('printers that stand in racks', () => {
  const WINDOW: Layout = { sides: [['H'], ['I']], shelfSize: 3 };

  const racked = (): FakePrinter[] => [
    printer('404', 'MK4S', { [FILE]: 4096 }, { tags: ['rack: A1'] }),
    printer('405', 'MK4S', { [FILE]: 4096 }, { tags: ['rack: A2'] }),
    printer('440', 'MK4S', { [FILE]: 4096 }, { tags: ['rack: H1'] }),
    printer('441', 'MK4S', { [FILE]: 4096 }, { tags: ['rack: H2'] }),
  ];

  it('sends to the rack the operator takes first, not the first name', async () => {
    const { farm, state } = await opened(racked(), WINDOW);
    await send(state, 2);

    expect(farm.added.map((add) => add.printer)).toEqual(['440', '441']);
  });

  it('starts a second job on the other side of the room', async () => {
    const printers = [
      printer('440', 'MK4S', { [FILE]: 4096 }, { tags: ['rack: H1'] }),
      printer('441', 'MK4S', { [FILE]: 4096 }, { tags: ['rack: H2'] }),
      printer('446', 'MK4S', { [FILE]: 4096 }, { tags: ['rack: I1'] }),
    ];
    const { farm, state } = await opened(printers, WINDOW);
    await send(state, 1);
    await send(state, 1);

    // The first went to H. H2 is ready too, but the second starts in I.
    expect(farm.added.map((add) => add.printer)).toEqual(['440', '446']);
  });

  it('keeps a job to the rack it is already in', async () => {
    const printers = racked();
    // Only 405 is ready at first, so the job starts in rack A.
    for (const other of [printers[0], printers[2], printers[3]]) {
      if (other !== undefined) other.ready = false;
    }
    const { farm, state } = await opened(printers, WINDOW);
    await send(state, 2);
    expect(farm.added.map((add) => add.printer)).toEqual(['405']);

    // Now 404 and 440 are ready. Rack H is at the head of a side, but the
    // job is in rack A, so 404 gets the second copy.
    printers[0]!.ready = true;
    printers[2]!.ready = true;
    await state.pass();

    expect(farm.added.map((add) => add.printer)).toEqual(['405', '404']);
  });

  it('does not offer the rack tags as tags to pick by', async () => {
    const { state } = await opened(racked());

    expect(state.tags).toEqual([]);
  });
});

describe('a printer that refuses to list', () => {
  it('is named as not answering, and its files are not counted', async () => {
    const printers = home();
    if (printers[0] !== undefined) {
      printers[0].refuseList = "Won't accept commands in error state";
    }
    const { state } = await opened(printers);

    expect(state.shown.silent).toEqual(['MK4S1']);
    expect(state.tree?.files.map((file) => file.holders)).toEqual([
      ['id-MK4S2'],
    ]);
  });
});

describe('finding a file', () => {
  it('opens on the first printer type, or the one looked at last', async () => {
    const farm = fakeFarm(home());
    let kept: string | undefined;
    const options = {
      fleet: farm.fleet,
      queues: farm.queues,
      shared: fakeShared(() => 0),
      waits: WAITS,
      remembered: {
        get: () => kept,
        set: (model: string) => {
          kept = model;
        },
      },
    };
    const state = new FarmState(options);
    await state.load();

    expect(state.model).toBe('MK4S');
    expect(state.trail).toEqual([]);
    expect(state.parent).toBeUndefined();

    await state.setModel('XL');
    await state.open('usb/1-Assemblies');

    expect(state.trail).toEqual([
      { name: '1-Assemblies', path: 'usb/1-Assemblies' },
    ]);
    expect(state.parent).toBe('usb');

    const again = new FarmState(options);
    await again.load();

    expect(again.model).toBe('XL');
  });

  it('finds a file under every printer type at once, each with its type', async () => {
    const { state } = await opened(home());
    await state.setModel('');

    expect(state.tree).toBeUndefined();
    expect(state.shown.files).toEqual([]);

    await state.find('h');

    expect(
      state.shown.files.map((file) => [file.model, file.path, file.asked]),
    ).toEqual([
      ['MK4S', FILE, 2],
      ['XL', 'usb/1-Assemblies/other_2h.bgcode', 1],
    ]);
    expect(state.shown.folders).toEqual([]);

    const other = state.shown.files[1];
    if (other === undefined) throw new Error('no file');
    state.setWanted(other, 1);

    expect(state.wantedOf(other)).toBe(1);
    expect(state.basket[0]?.model).toBe('XL');

    await state.preview(other);

    expect(state.plans[0]?.plan.chosen.map((chosen) => chosen.name)).toEqual([
      'XL',
    ]);
  });

  it('searches the folder on screen and every folder below it', async () => {
    const { state } = await opened(home());
    await state.open('usb');

    expect(state.shown.files).toEqual([]);

    await state.find('bracket');

    expect(state.searching).toBe(false);
    expect(state.shown.files.map((file) => file.path)).toEqual([FILE]);
    expect(state.shown.files[0]?.holders).toEqual(['id-MK4S1', 'id-MK4S2']);

    await state.find('rivian');

    expect(state.shown.files).toEqual([]);
    expect(state.shown.folders.map((folder) => folder.path)).toEqual([
      'usb/1-Assemblies/2-Rivian',
    ]);

    // Opening a folder ends the search.
    await state.open('usb/1-Assemblies');

    expect(state.search).toBe('');
    expect(state.deep).toBeUndefined();
  });
});

describe('one opened file', () => {
  it('opens with no copies and plans again as the quantity changes', async () => {
    const { farm, state } = await opened(home());
    const file = state.shown.files[0];
    if (file === undefined) throw new Error('no file');

    await state.pick(file);

    expect(state.picked?.quantity).toBe(0);
    expect(state.pickedPlan?.chosen).toEqual([]);
    expect(state.pickedPlan?.spare.map((spare) => spare.name)).toEqual([
      'MK4S1',
      'MK4S2',
    ]);
    // The XL cannot print an MK4S file, so it is not listed.
    expect(state.pickedPlan?.refused).toEqual([]);

    state.setPicked(1);

    expect(state.pickedPlan?.chosen.map((chosen) => chosen.name)).toEqual([
      'MK4S1',
    ]);

    state.setPicked(5);

    expect(state.pickedPlan?.chosen.map((chosen) => chosen.name)).toEqual([
      'MK4S1',
      'MK4S2',
    ]);
    expect(state.pickedPlan?.shortfall).toBe(3);
    // Nothing is queued by looking.
    expect(farm.added).toEqual([]);
    expect(state.shared.jobs).toEqual([]);

    state.back();

    expect(state.picked).toBeUndefined();
    expect(state.pickedPlan).toBeUndefined();
  });

  it('follows a printer that is marked ready while the file is open', async () => {
    const { farm, state } = await opened(home());
    farm.printers[0]!.ready = false;
    const file = state.shown.files[0];
    if (file === undefined) throw new Error('no file');
    await state.pick(file);

    expect(
      state.pickedPlan?.refused.map((row) => [row.candidate.name, row.reason]),
    ).toEqual([['MK4S1', 'not_ready']]);

    const asked = farm.calls.length;
    farm.printers[0]!.ready = true;
    await state.refreshPicked();

    expect(state.pickedPlan?.refused).toEqual([]);
    expect(state.pickedPlan?.spare.map((spare) => spare.name)).toEqual([
      'MK4S1',
      'MK4S2',
    ]);
    // The printers are not asked about the file again.
    expect(
      farm.calls.slice(asked).filter((call) => call.startsWith('list ')),
    ).toEqual([]);
  });

  it('adds the job, closes the file and says what was sent', async () => {
    const { farm, state } = await opened(home());
    await send(state, 3);

    expect(state.picked).toBeUndefined();
    expect(farm.added).toHaveLength(2);
    expect(state.submitted).toMatchObject({ jobs: 1, quantity: 3, sent: 2 });
  });

  it('does not dispatch a quantity of zero', async () => {
    const { state } = await opened(home());
    await send(state, 0);

    expect(state.picked).toBeDefined();
    expect(state.shared.jobs).toEqual([]);
  });
});

describe('the shared queue', () => {
  it('holds the copies no printer can take and sends them as printers get ready', async () => {
    const { farm, state } = await opened(home());
    await send(state, 5);

    // Two printers hold the file, so two copies go out and three wait.
    expect(farm.added).toHaveLength(2);
    expect(state.shared.jobs[0]?.remaining).toBe(3);

    // Nothing changed on the printers, so another pass sends nothing.
    expect(await state.pass()).toBe(0);
    expect(farm.added).toHaveLength(2);

    // MK4S1 starts its copy. A printer that prints is not ready, so it gets
    // nothing behind its print.
    const first = farm.printers[0]?.entries?.[0];
    if (first === undefined) throw new Error('no entry');
    farm.printers[0]!.entries = [{ ...first, state: 'printing' }];
    farm.printers[0]!.free = false;
    farm.printers[0]!.ready = false;

    expect(await state.pass()).toBe(0);
    expect(farm.added).toHaveLength(2);

    // The print ends and a person marks the bed clear: it takes the next.
    farm.printers[0]!.entries = [];
    farm.printers[0]!.history = [
      { ...first, state: 'ended', outcome: 'finished' },
    ];
    farm.printers[0]!.free = true;
    farm.printers[0]!.ready = true;

    expect(await state.pass()).toBe(1);
    expect(farm.added.map((add) => add.printer)).toEqual([
      'MK4S1',
      'MK4S2',
      'MK4S1',
    ]);
    expect(placed(state)).toEqual([
      ['MK4S1', 'done'],
      ['MK4S2', 'queued'],
      ['MK4S1', 'queued'],
    ]);
    expect(state.shared.jobs[0]?.remaining).toBe(2);
  });

  it('shows the same queue to a second person and never doubles a copy', async () => {
    const { farm, state, another } = await opened(home());
    await send(state, 5);

    const second = another();
    await second.load();

    expect(second.shared.jobs.map((job) => job.name)).toEqual([
      'Bracket_MK3.2_1h25m.bgcode',
    ]);
    // Both pages run passes. The printers still hold their waiting copies.
    await Promise.all([state.pass(), second.pass()]);
    expect(farm.added).toHaveLength(2);
  });

  it('serves the jobs in order, and a move changes who is served', async () => {
    const { farm, state } = await opened(home());
    await send(state, 2);
    await send(state, 1);
    await send(state, 1);

    // Both printers hold a copy of the first job. The others wait.
    expect(state.shared.jobs.map((job) => job.remaining)).toEqual([0, 1, 1]);

    const last = state.shared.jobs[2];
    if (last === undefined) throw new Error('no job');
    const before = state.shared.jobs.map((job) => job.id);
    await state.move(last, -1);
    expect(state.shared.jobs.map((job) => job.id)).toEqual([
      before[0],
      before[2],
      before[1],
    ]);

    // One printer ends its print and is ready again: the moved job gets it.
    const entry = farm.printers[0]?.entries?.[0];
    if (entry === undefined) throw new Error('no entry');
    farm.printers[0]!.entries = [];
    farm.printers[0]!.history = [
      { ...entry, state: 'ended', outcome: 'finished' },
    ];
    await state.pass();

    expect(placed(state, 1)).toEqual([['MK4S1', 'queued']]);
    expect(placed(state, 2)).toEqual([]);
  });

  it('changes a quantity, and never below the copies that have a printer', async () => {
    const { farm, state } = await opened(home());
    await send(state, 2);
    const job = state.shared.jobs[0];
    if (job === undefined) throw new Error('no job');

    await state.setQuantity(job, 4);
    expect(state.shared.jobs[0]?.remaining).toBe(2);

    await state.setQuantity(job, 1);
    expect(state.fault).toBe('dispatch/INVALID');
    expect(state.shared.jobs[0]?.quantity).toBe(4);
    expect(farm.added).toHaveLength(2);
  });

  it('cancels a job: waiting copies leave their printers, a printing one stays', async () => {
    const { farm, state } = await opened(home());
    await send(state, 5);
    const entry = farm.printers[0]?.entries?.[0];
    if (entry === undefined) throw new Error('no entry');
    farm.printers[0]!.entries = [{ ...entry, state: 'printing' }];
    // No pass has recorded the print yet when the job is cancelled.
    const job = state.shared.jobs[0];
    if (job === undefined) throw new Error('no job');

    await state.cancel(job);

    expect(state.shared.jobs[0]?.state).toBe('cancelled');
    expect(farm.printers[1]?.entries).toEqual([]);
    expect(farm.printers[0]?.entries?.map((kept) => kept.state)).toEqual([
      'printing',
    ]);
    // No further copy goes out.
    expect(await state.pass()).toBe(0);
    expect(farm.added).toHaveLength(2);
  });

  it('shows a refusal for one printer, still queues the others, and rests that printer', async () => {
    const printers = home();
    if (printers[0] !== undefined) {
      printers[0].refuseAdd = 'simple-queue/QUEUE_FULL';
    }
    const { farm, state, later } = await opened(printers);
    await send(state, 2);

    expect(farm.added.map((add) => add.printer)).toEqual(['MK4S2']);
    expect(placed(state)).toEqual([
      ['MK4S1', 'refused'],
      ['MK4S2', 'queued'],
    ]);
    expect(state.shared.jobs[0]?.copies[0]?.refusal).toBe(
      'simple-queue/QUEUE_FULL',
    );
    expect(state.shared.jobs[0]?.remaining).toBe(1);

    // The printer that refused is not asked again at once.
    expect(await state.pass()).toBe(0);

    later(REFUSAL_REST_MS + 1);
    expect(await state.pass()).toBe(1);
    expect(farm.added.map((add) => add.printer)).toEqual(['MK4S2', 'MK4S1']);
  });

  it('marks a copy its printer could not start as blocked, and moves it off', async () => {
    const { farm, state } = await opened(home());
    await send(state, 1);
    const entry = farm.printers[0]?.entries?.[0];
    if (entry === undefined) throw new Error('no entry');
    // The sync replaced the file, and the printer refused to start the old one.
    farm.printers[0]!.files = {};
    farm.printers[0]!.entries = [
      { ...entry, note: 'send_failed', detail: 'FILE_NOT_FOUND' },
    ];
    await state.pass();

    const job = state.shared.jobs[0];
    const copy = job?.copies[0];
    if (job === undefined || copy === undefined) throw new Error('no copy');
    expect(state.viewOf(copy)).toBe('blocked');

    await state.removeCopy(job, copy);

    // The entry left MK4S1, and the copy went to the printer that holds the file.
    expect(farm.printers[0]?.entries).toEqual([]);
    expect(placed(state)).toEqual([
      ['MK4S1', 'gone'],
      ['MK4S2', 'queued'],
    ]);
  });

  it('takes a job off the list by itself once every copy printed', async () => {
    const { farm, state } = await opened(home());
    await send(state, 1);
    const entry = farm.printers[0]?.entries?.[0];
    if (entry === undefined) throw new Error('no entry');
    farm.printers[0]!.entries = [];
    farm.printers[0]!.history = [
      { ...entry, state: 'ended', outcome: 'finished' },
    ];
    await state.pass();

    expect(state.shared.jobs).toEqual([]);
  });

  it('keeps a job with a failed copy until a person removes it', async () => {
    const { farm, state } = await opened(home());
    await send(state, 1);
    const entry = farm.printers[0]?.entries?.[0];
    if (entry === undefined) throw new Error('no entry');
    farm.printers[0]!.entries = [];
    farm.printers[0]!.history = [
      { ...entry, state: 'ended', outcome: 'failed' },
    ];
    await state.pass();

    const job = state.shared.jobs[0];
    if (job === undefined) throw new Error('no job');
    expect(placed(state)).toEqual([['MK4S1', 'failed']]);
    expect(state.isFinished(job)).toBe(true);
    expect(state.isSettled(job)).toBe(false);

    await state.remove(job);
    expect(state.shared.jobs).toEqual([]);
  });

  it('takes a cancelled job off the list at once when none of it prints', async () => {
    const { farm, state } = await opened(home());
    await send(state, 5);
    const job = state.shared.jobs[0];
    if (job === undefined) throw new Error('no job');

    await state.cancel(job);

    expect(state.shared.jobs).toEqual([]);
    expect(farm.printers[0]?.entries).toEqual([]);
    expect(farm.printers[1]?.entries).toEqual([]);
  });

  it('takes a cancelled job off the list when its last print ends', async () => {
    const { farm, state } = await opened(home());
    await send(state, 2);
    const entry = farm.printers[0]?.entries?.[0];
    if (entry === undefined) throw new Error('no entry');
    farm.printers[0]!.entries = [{ ...entry, state: 'printing' }];
    const job = state.shared.jobs[0];
    if (job === undefined) throw new Error('no job');

    await state.cancel(job);
    expect(state.shared.jobs.map((kept) => kept.state)).toEqual(['cancelled']);

    farm.printers[0]!.entries = [];
    farm.printers[0]!.history = [
      { ...entry, state: 'ended', outcome: 'finished' },
    ];
    await state.pass();

    expect(state.shared.jobs).toEqual([]);
  });
});
