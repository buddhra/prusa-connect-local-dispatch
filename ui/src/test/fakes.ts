// A farm in memory: printers, the files each holds, and their queues. The
// tests drive the page's state against it, and read back what was queued.
import { ApiError } from '@prusa/connect';

import type { FleetApi, Listed, Listing, Printer } from '../data/farm';
import type { Board, Queue, QueueApi, QueueEntry } from '../data/queue';

export interface FakePrinter extends Printer {
  /** The files on the USB drive: path to size. */
  files: Record<string, number>;
  state?: string;
  free?: boolean;
  ready?: boolean;
  entries?: QueueEntry[];
  mayChange?: boolean;
  remainingSeconds?: number;
  /** The code the next add is refused with. */
  refuseAdd?: string;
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
      ready: held.ready ?? false,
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
    readHistory: () => Promise.resolve({ history: [] }),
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
      held.entries = (held.entries ?? []).filter((kept) => kept.id !== entry);

      return Promise.resolve(queueOf(held));
    },
  };

  return { fleet, queues, printers, added, calls };
};

/** A store in memory. */
export const memoryStore = (): {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
} => {
  const held = new Map<string, string>();

  return {
    get: (key) => held.get(key),
    set: (key, value) => {
      held.set(key, value);
    },
  };
};
