// A farm in memory: printers, the files each holds, and their queues. The
// tests drive the page's state against it, and read back what was queued.
import { ApiError } from '@prusa/connect';

import type { FleetApi, Listed, Listing, Printer } from '../data/farm';
import type { Board, Queue, QueueApi, QueueEntry } from '../data/queue';
import type {
  SharedApi,
  SharedCopy,
  SharedJob,
  SharedQueue,
} from '../data/shared';
import { type Layout, NO_LAYOUT } from '../domain/rack';

export interface FakePrinter extends Printer {
  /** The files on the USB drive: path to size. */
  files: Record<string, number>;
  state?: string;
  free?: boolean;
  ready?: boolean;
  entries?: QueueEntry[];
  /** The ended prints of the printer's queue. */
  history?: QueueEntry[];
  mayChange?: boolean;
  remainingSeconds?: number;
  /** The code the next add is refused with. */
  refuseAdd?: string;
  /** The printer's reason for refusing to list any path. */
  refuseList?: string;
}

export const printer = (
  name: string,
  model: string,
  files: Record<string, number>,
  more: Partial<FakePrinter> = {},
): FakePrinter => ({
  id: `id-${name}`,
  name,
  model,
  connected: true,
  tags: [],
  errors: [],
  materials: [],
  files,
  ...more,
});

const leaf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

const listed = (path: string, folder: boolean, size = 0): Listed => ({
  path,
  name: leaf(path),
  folder,
  size,
});

export interface FakeFarm {
  readonly fleet: FleetApi;
  readonly queues: QueueApi;
  readonly printers: FakePrinter[];
  /** Every add that reached a queue: the printer's name and the path. */
  readonly added: { printer: string; path: string }[];
  /** Every request that would write to or delete from a drive. There is no such call. */
  readonly calls: string[];
}

export const fakeFarm = (printers: FakePrinter[]): FakeFarm => {
  const added: { printer: string; path: string }[] = [];
  const calls: string[] = [];
  let serial = 0;

  const byId = (id: string): FakePrinter => {
    const found = printers.find((candidate) => candidate.id === id);
    if (found === undefined) {
      throw new ApiError(404, undefined);
    }

    return found;
  };

  const queueOf = (held: FakePrinter): Queue => ({
    device_id: held.id,
    entries: held.entries ?? [],
    printer: {
      name: held.name,
      model: held.model,
      state: held.state ?? 'IDLE',
      connected: held.connected,
      free: held.free ?? true,
      ready: held.ready ?? true,
    },
    may_change: held.mayChange ?? true,
    starts_alone: false,
    limits: { max_waiting: 30 },
    ...(held.remainingSeconds === undefined
      ? {}
      : { remaining_seconds: held.remainingSeconds }),
  });

  const fleet: FleetApi = {
    printers: () => {
      calls.push('printers');

      return Promise.resolve(printers);
    },
    list: (device, path): Promise<Listing> => {
      calls.push(`list ${path}`);
      const held = byId(device);
      if (held.refuseList !== undefined) {
        return Promise.resolve({
          self: listed(path, true),
          items: [],
          reading: false,
          fault: held.refuseList,
        });
      }

      const size = held.files[path];
      if (size !== undefined) {
        return Promise.resolve({
          self: listed(path, false, size),
          items: [],
          reading: false,
        });
      }

      const prefix = `${path}/`;
      const under = Object.keys(held.files).filter((file) =>
        file.startsWith(prefix),
      );
      if (under.length === 0 && path !== 'usb') {
        return Promise.resolve({
          self: listed(path, true),
          items: [],
          reading: false,
          fault: 'FILE_NOT_FOUND',
        });
      }

      const items = new Map<string, Listed>();
      for (const file of under) {
        const rest = file.slice(prefix.length);
        const cut = rest.indexOf('/');
        const child = cut === -1 ? file : `${prefix}${rest.slice(0, cut)}`;
        items.set(child, listed(child, cut !== -1, held.files[child] ?? 0));
      }

      return Promise.resolve({
        self: listed(path, true),
        items: [...items.values()],
        reading: false,
      });
    },
  };

  const queues: QueueApi = {
    readBoard: (): Promise<Board> => {
      calls.push('board');

      return Promise.resolve({ queues: printers.map(queueOf) });
    },
    readHistory: (device) =>
      Promise.resolve({ history: byId(device).history ?? [] }),
    addEntry: (device, path) => {
      calls.push(`add ${path}`);
      const held = byId(device);
      if (held.refuseAdd !== undefined) {
        const code = held.refuseAdd;
        delete held.refuseAdd;

        return Promise.reject(
          new ApiError(409, {
            code,
            title: code,
            status: 409,
          } as never),
        );
      }

      serial += 1;
      held.entries = [
        ...(held.entries ?? []),
        {
          id: `entry-${String(serial)}`,
          path,
          name: leaf(path),
          storage: '',
          state: 'waiting',
          added_at: new Date(1_800_000_000_000 + serial).toISOString(),
        },
      ];
      added.push({ printer: held.name, path });

      return Promise.resolve(queueOf(held));
    },
    removeEntry: (device, entry) => {
      calls.push(`remove ${entry}`);
      const held = byId(device);
      const found = (held.entries ?? []).find((kept) => kept.id === entry);
      // Print queue refuses to take off a file that is printing.
      if (found !== undefined && found.state !== 'waiting') {
        return Promise.reject(
          new ApiError(409, {
            code: 'simple-queue/ENTRY_BUSY',
            title: 'busy',
            status: 409,
          } as never),
        );
      }

      held.entries = (held.entries ?? []).filter((kept) => kept.id !== entry);

      return Promise.resolve(queueOf(held));
    },
  };

  return { fleet, queues, printers, added, calls };
};

const refusal = (code: string): ApiError =>
  new ApiError(409, {
    code: `dispatch/${code}`,
    title: code,
    status: 409,
  } as never);

/**
 * The shared queue in memory, with the rules of the module's process: a job
 * never gets more copies than its quantity, and a printer holds one copy
 * that has not started.
 */
export const fakeShared = (
  now: () => number = () => 1_800_000_000_000,
): SharedApi & { jobs: SharedJob[]; layout: Layout } => {
  const laid = { layout: NO_LAYOUT };
  type Job = { -readonly [K in keyof SharedJob]: SharedJob[K] } & {
    copies: SharedCopy[];
  };
  const jobs: Job[] = [];
  let serial = 0;
  let rev = 0;

  const counted = new Set(['claimed', 'queued', 'printing', 'done', 'failed']);
  const view = (): SharedQueue => {
    rev += 1;
    for (const job of jobs) {
      job.remaining =
        job.state === 'open'
          ? Math.max(
              0,
              job.quantity -
                job.copies.filter((copy) => counted.has(copy.state)).length,
            )
          : 0;
    }

    return {
      rev,
      jobs: jobs.map((job) => ({ ...job, copies: [...job.copies] })),
    };
  };
  const find = (id: string): Job => {
    const job = jobs.find((other) => other.id === id);
    if (job === undefined) {
      throw refusal('JOB_NOT_FOUND');
    }

    return job;
  };
  const stamp = (): string => new Date(now()).toISOString();

  return {
    jobs,
    get layout() {
      return laid.layout;
    },
    set layout(layout: Layout) {
      laid.layout = layout;
    },
    read: () => Promise.resolve(view()),
    settings: () =>
      Promise.resolve({
        rack_sides: laid.layout.sides,
        shelf_size: laid.layout.shelfSize,
      }),
    addJob: (sent) => {
      serial += 1;
      const id = `job-${String(serial)}`;
      jobs.push({
        id,
        ...sent,
        state: 'open',
        created_by: 'user:ada',
        created_at: stamp(),
        copies: [],
        remaining: sent.quantity,
      });

      return Promise.resolve({ ...view(), job_id: id });
    },
    setQuantity: (id, quantity) => {
      const job = find(id);
      if (
        quantity < job.copies.filter((copy) => counted.has(copy.state)).length
      ) {
        return Promise.reject(refusal('INVALID'));
      }

      job.quantity = quantity;

      return Promise.resolve(view());
    },
    move: (id, position) => {
      const at = jobs.indexOf(find(id));
      const [job] = jobs.splice(at, 1);
      if (job !== undefined) {
        jobs.splice(position, 0, job);
      }

      return Promise.resolve(view());
    },
    cancel: (id) => {
      find(id).state = 'cancelled';

      return Promise.resolve(view());
    },
    remove: (id) => {
      jobs.splice(jobs.indexOf(find(id)), 1);

      return Promise.resolve(view());
    },
    claim: (id, device, printer) => {
      const job = find(id);
      view();
      if (job.state !== 'open' || job.remaining === 0) {
        return Promise.reject(refusal('NOTHING_LEFT'));
      }

      const taken = jobs.some((other) =>
        other.copies.some(
          (copy) =>
            copy.device === device &&
            (copy.state === 'claimed' || copy.state === 'queued'),
        ),
      );
      if (taken) {
        return Promise.reject(refusal('PRINTER_TAKEN'));
      }

      serial += 1;
      const copy: SharedCopy = {
        id: `copy-${String(serial)}`,
        device,
        printer,
        state: 'claimed',
        by: 'user:ada',
        updated_at: stamp(),
      };
      job.copies.push(copy);

      return Promise.resolve({ ...view(), copy });
    },
    setCopy: (id, copyId, change) => {
      const job = find(id);
      const at = job.copies.findIndex((copy) => copy.id === copyId);
      const held = job.copies[at];
      if (held === undefined) {
        return Promise.reject(refusal('COPY_NOT_FOUND'));
      }

      job.copies[at] = { ...held, ...change, updated_at: stamp() };

      return Promise.resolve(view());
    },
  };
};
