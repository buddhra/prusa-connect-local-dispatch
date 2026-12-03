// The dispatcher: it reads what each copy is doing, and gives the copies that
// still need a printer to the printers that can take one now. It runs in the
// page, as the person on it, because Print queue takes files from people only.
// The shared queue reserves each printer first, so two pages that dispatch at
// the same moment never give one printer two copies.
import { makePlan } from '../domain/plan';
import { type Layout, NO_LAYOUT, type Place, placeOf } from '../domain/rack';
import {
  codeOf,
  type FleetApi,
  pooled,
  type Printer,
  readCandidates,
  type Waits,
  WIDTH,
} from './farm';
import type { Board, QueueApi, QueueEntry } from './queue';
import type {
  CopyState,
  SharedApi,
  SharedCopy,
  SharedJob,
  SharedQueue,
} from './shared';

export interface DispatchDeps {
  readonly fleet: FleetApi;
  readonly queues: QueueApi;
  readonly shared: SharedApi;
  readonly waits?: Waits;
  /** Now, in milliseconds. */
  readonly now?: () => number;
  /** How the operator laid the racks out. */
  readonly layout?: () => Layout;
}

/** A copy in one of these states is still on a printer. */
const LIVE: ReadonlySet<CopyState> = new Set(['claimed', 'queued', 'printing']);

/** A copy in one of these states holds its printer: it has not started. */
const STAGED: ReadonlySet<CopyState> = new Set(['claimed', 'queued']);

/** How long a printer that refused a job's copy is not offered that job again. */
export const REFUSAL_REST_MS = 10 * 60_000;

/** The notes Print queue puts on a waiting file that needs a person. */
const HOLDING_NOTES = new Set([
  'send_failed',
  'transfer_failed',
  'not_started',
  'owner_may_not',
  'no_storage',
  'taken_back',
]);

/** True when a waiting entry stops its printer's queue until a person acts. */
export const isBlocked = (entry: QueueEntry | undefined): boolean =>
  entry?.state === 'waiting' &&
  entry.note !== undefined &&
  HOLDING_NOTES.has(entry.note);

/** What a copy is doing, from its Print queue entry. No entry means it left the queue. */
export const stateOfEntry = (
  entry: QueueEntry | undefined,
): Exclude<CopyState, 'claimed'> => {
  switch (entry?.state) {
    case undefined:
      return 'gone';
    case 'waiting':
      return 'queued';
    case 'ended':
      return entry.outcome === 'finished' ? 'done' : 'failed';
    default:
      return 'printing';
  }
};

/** Every Print queue entry on the board, by id. */
export const entriesOf = (board: Board): Map<string, QueueEntry> => {
  const found = new Map<string, QueueEntry>();
  for (const queue of board.queues ?? []) {
    for (const entry of queue.entries ?? []) {
      found.set(entry.id, entry);
    }
  }

  return found;
};

/**
 * Records in the shared queue what each copy on a printer is doing now. A
 * copy the board no longer names is looked for in its printer's history. It
 * answers the queue as it then reads, and the entries it read.
 */
export const syncCopies = async (
  deps: DispatchDeps,
  queue: SharedQueue,
  board: Board,
): Promise<{ queue: SharedQueue; entries: Map<string, QueueEntry> }> => {
  const entries = entriesOf(board);
  const watched: { job: SharedJob; copy: SharedCopy }[] = [];

  for (const job of queue.jobs) {
    for (const copy of job.copies) {
      if (copy.entry_id !== undefined && LIVE.has(copy.state)) {
        watched.push({ job, copy });
      }
    }
  }

  const ended = new Set<string>();
  for (const { copy } of watched) {
    if (copy.entry_id !== undefined && !entries.has(copy.entry_id)) {
      ended.add(copy.device);
    }
  }

  // A printer whose history cannot be read is not judged: its copies stay
  // as they are until the next pass.
  const unread = new Set<string>();
  await pooled([...ended], WIDTH, async (device) => {
    try {
      const history = await deps.queues.readHistory(device);
      for (const entry of history.history ?? []) {
        entries.set(entry.id, entry);
      }
    } catch {
      unread.add(device);
    }
  });

  let latest = queue;
  for (const { job, copy } of watched) {
    const entry = entries.get(copy.entry_id ?? '');
    if (entry === undefined && unread.has(copy.device)) {
      continue;
    }

    // Print queue lets nobody remove a file that prints. So a printing copy
    // its printer no longer names has ended, and how is not known: it is
    // recorded as failed, which a person checks and which is not sent again.
    const state =
      entry === undefined && copy.state === 'printing'
        ? 'failed'
        : stateOfEntry(entry);
    if (state !== copy.state) {
      try {
        latest = await deps.shared.setCopy(job.id, copy.id, { state });
      } catch {
        // Another page removed the job or the copy. The next read shows it.
      }
    }
  }

  return { queue: latest, entries };
};

/** The printers a job may use: every printer, or those that carry its tag. */
export const scopeOf = (
  printers: readonly Printer[],
  tag: string | undefined,
): readonly Printer[] =>
  tag === undefined || tag === ''
    ? printers
    : printers.filter((printer) => printer.tags.includes(tag));

/** The printers the shared queue holds for a copy that has not started. */
export const reservedIn = (queue: SharedQueue): Set<string> => {
  const reserved = new Set<string>();
  for (const job of queue.jobs) {
    for (const copy of job.copies) {
      if (STAGED.has(copy.state)) {
        reserved.add(copy.device);
      }
    }
  }

  return reserved;
};

const restingFor = (job: SharedJob, now: number): string[] =>
  job.copies
    .filter(
      (copy) =>
        copy.state === 'refused' &&
        now - Date.parse(copy.updated_at) < REFUSAL_REST_MS,
    )
    .map((copy) => copy.device);

export interface Dispatched {
  readonly queue: SharedQueue;
  readonly entries: Map<string, QueueEntry>;
  /** How many copies were added to a Print queue in this pass. */
  readonly sent: number;
}

/**
 * One pass: record what the copies are doing, then serve the jobs in order.
 * Each job's waiting copies go to the best printers that can take one now.
 */
/**
 * Where a job has copies that are on a printer, and those that printed too
 * unless only the `live` ones are asked for.
 */
export const placesOf = (
  job: SharedJob,
  printers: readonly Printer[],
  live = false,
): Place[] => {
  const places: Place[] = [];
  for (const copy of job.copies) {
    if (LIVE.has(copy.state) || (!live && copy.state === 'done')) {
      const tags = printers.find((printer) => printer.id === copy.device)?.tags;
      const place = tags === undefined ? undefined : placeOf(tags);
      if (place !== undefined) {
        places.push(place);
      }
    }
  }

  return places;
};

export const dispatch = async (
  deps: DispatchDeps,
  printers: readonly Printer[],
): Promise<Dispatched> => {
  const now = (deps.now ?? Date.now)();
  const board = await deps.queues.readBoard();
  const synced = await syncCopies(deps, await deps.shared.read(), board);
  let queue = synced.queue;
  const reserved = reservedIn(queue);
  let sent = 0;

  for (const listed of queue.jobs) {
    // An earlier job's send may have changed this one, so it is read again.
    const job = queue.jobs.find((other) => other.id === listed.id);
    if (job?.state !== 'open' || job.remaining === 0) {
      continue;
    }

    const candidates = await readCandidates(
      deps.fleet,
      board,
      scopeOf(printers, job.tag),
      {
        path: job.path,
        size: job.size,
        model: job.model,
        ...(job.estimated_seconds === undefined
          ? {}
          : { estimatedSeconds: job.estimated_seconds }),
      },
      { reserved, ...(deps.waits === undefined ? {} : { waits: deps.waits }) },
    );
    const plan = makePlan(
      candidates,
      job.model,
      job.remaining,
      restingFor(job, now),
      {
        layout: deps.layout?.() ?? NO_LAYOUT,
        held: placesOf(job, printers),
        others: queue.jobs
          .filter((other) => other.id !== job.id)
          .flatMap((other) => placesOf(other, printers, true)),
      },
    );

    for (const printer of plan.chosen) {
      let copy: SharedCopy;
      try {
        const claimed = await deps.shared.claim(
          job.id,
          printer.deviceId,
          printer.name,
        );
        copy = claimed.copy;
        queue = claimed;
      } catch (err) {
        // Another page took the printer, or the job needs no further copy.
        if (codeOf(err).endsWith('/PRINTER_TAKEN')) {
          reserved.add(printer.deviceId);
          continue;
        }

        break;
      }

      reserved.add(printer.deviceId);
      try {
        const added = await deps.queues.addEntry(printer.deviceId, job.path);
        // The answer is the whole queue. The copy is the newest entry of that path.
        const entry = (added.entries ?? [])
          .filter((candidate) => candidate.path === job.path)
          .sort((a, b) => b.added_at.localeCompare(a.added_at))[0];
        queue =
          entry === undefined
            ? await deps.shared.setCopy(job.id, copy.id, {
                state: 'refused',
                refusal: 'NOT_QUEUED',
              })
            : await deps.shared.setCopy(job.id, copy.id, {
                state: stateOfEntry(entry) === 'queued' ? 'queued' : 'printing',
                entry_id: entry.id,
              });
        if (entry !== undefined) {
          synced.entries.set(entry.id, entry);
          sent += 1;
        }
      } catch (err) {
        reserved.delete(printer.deviceId);
        queue = await deps.shared.setCopy(job.id, copy.id, {
          state: 'refused',
          refusal: codeOf(err),
        });
      }
    }
  }

  return { queue, entries: synced.entries, sent };
};
