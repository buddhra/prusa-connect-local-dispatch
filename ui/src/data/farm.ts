// Everything the page reads and sends, behind one interface a test can stub:
// the fleet, each printer's files, and the queues.
import { ApiError, type PrusaConnect } from '@prusa/connect';

import { byName, secondsInName } from '../domain/filename';
import type { EntryView, JobCopy } from '../domain/jobs';
import type { Candidate, FilePresence } from '../domain/plan';
import type { Board, Queue, QueueApi } from './queue';

/** One printer of the fleet. */
export interface Printer {
  readonly id: string;
  readonly name: string;
  readonly model: string;
  readonly connected: boolean;
  readonly tags: readonly string[];
  /** The reasons of the issues with the severity error. */
  readonly errors: readonly string[];
}

/** One file or folder as a printer lists it. */
export interface Listed {
  readonly path: string;
  readonly name: string;
  readonly folder: boolean;
  readonly size: number;
  readonly estimatedSeconds?: number;
}

/** One folder of one printer, as the server holds it. */
export interface Listing {
  /** The file or folder the path itself names. */
  readonly self: Listed;
  readonly items: readonly Listed[];
  /** True while the printer is still reading the path. */
  readonly reading: boolean;
  /** The machine's reason when the read failed, such as FILE_NOT_FOUND. */
  readonly fault?: string;
}

/** What the page needs of the core. */
export interface FleetApi {
  printers(signal?: AbortSignal): Promise<Printer[]>;
  list(
    device: string,
    path: string,
    refresh: boolean,
    signal?: AbortSignal,
  ): Promise<Listing>;
}

type CoreClient = Pick<PrusaConnect, 'listDevices' | 'listDeviceFiles'>;

const PAGE = 100;

export const fleetOn = (client: CoreClient): FleetApi => ({
  printers: async (signal) => {
    const found: Printer[] = [];

    for (;;) {
      const page = await client.listDevices(
        { query: { limit: PAGE, offset: found.length } },
        signal,
      );
      const items = page.items ?? [];

      for (const device of items) {
        found.push({
          id: device.id,
          name: device.name,
          model: device.model,
          connected: device.connected,
          tags: device.tags ?? [],
          errors: (device.issues ?? [])
            .filter((issue) => issue.severity === 'error')
            .map((issue) => issue.reason),
        });
      }

      if (items.length === 0 || found.length >= page.total) {
        return found;
      }
    }
  },
  list: async (device, path, refresh, signal) => {
    const listed = await client.listDeviceFiles(
      { path: { device_id: device }, query: { path, refresh } },
      signal,
    );
    const view = (file: (typeof listed)['directory']): Listed => ({
      path: file.path,
      name: file.display_name ?? file.name,
      folder: file.folder,
      size: file.size,
      ...(file.estimated_seconds === undefined
        ? {}
        : { estimatedSeconds: file.estimated_seconds }),
    });
    const reason = listed.fault?.params.reason;

    return {
      self: view(listed.directory),
      items: (listed.items ?? []).map(view),
      reading: listed.reading === true,
      ...(listed.fault === undefined
        ? {}
        : { fault: typeof reason === 'string' ? reason : listed.fault.code }),
    };
  },
});

/** Runs `work` over `items`, at most `width` at a time, keeping the order. */
export const pooled = async <T, R>(
  items: readonly T[],
  width: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index] as T);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, () => worker()),
  );

  return results;
};

/** How many requests go to the server at once. A browser on plain HTTP opens six connections. */
export const WIDTH = 4;

const pause = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason as Error);
      },
      { once: true },
    );
  });

export interface Waits {
  /** The pause between two asks of a path the printer is still reading. */
  readonly pauseMs: number;
  /** How many times a path is asked again. */
  readonly tries: number;
}

export const DEFAULT_WAITS: Waits = { pauseMs: 1000, tries: 15 };

/**
 * One path of one printer, asked again while the printer reads it. A printer
 * that never answers is returned still reading, and the caller says so.
 */
export const settled = async (
  fleet: FleetApi,
  device: string,
  path: string,
  refresh: boolean,
  waits: Waits = DEFAULT_WAITS,
  signal?: AbortSignal,
): Promise<Listing> => {
  let listing = await fleet.list(device, path, refresh, signal);

  for (let tried = 0; listing.reading && tried < waits.tries; tried += 1) {
    await pause(waits.pauseMs, signal);
    listing = await fleet.list(device, path, false, signal);
  }

  return listing;
};

/** One file of the merged tree: a path and a size, and the printers that hold it. */
export interface FarmFile {
  readonly path: string;
  readonly name: string;
  readonly size: number;
  readonly estimatedSeconds?: number;
  /** The ids of the printers that hold this path at this size. */
  readonly holders: readonly string[];
}

export interface FarmFolder {
  readonly path: string;
  readonly name: string;
}

/** One folder, merged over the printers of one type. */
export interface Tree {
  readonly folders: readonly FarmFolder[];
  readonly files: readonly FarmFile[];
  /** How many printers were asked. */
  readonly asked: number;
  /** The names of the printers that did not answer. */
  readonly silent: readonly string[];
}

const PRINTABLE = /\.(?:bgcode|gcode|gco|g)$/iu;

/**
 * One folder as the printers of one type hold it. Two printers that hold
 * different sizes under one path hold two files, and each is its own row.
 */
export const readTree = async (
  fleet: FleetApi,
  printers: readonly Printer[],
  path: string,
  refresh: boolean,
  waits: Waits = DEFAULT_WAITS,
  signal?: AbortSignal,
): Promise<Tree> => {
  const folders = new Map<string, FarmFolder>();
  const files = new Map<string, FarmFile & { holders: string[] }>();
  const silent: string[] = [];

  await pooled(printers, WIDTH, async (printer) => {
    let listing: Listing;
    try {
      listing = await settled(fleet, printer.id, path, refresh, waits, signal);
    } catch (err) {
      if (signal?.aborted === true) {
        throw err;
      }

      silent.push(printer.name);

      return;
    }

    if (listing.reading) {
      silent.push(printer.name);

      return;
    }

    for (const item of listing.items) {
      if (item.folder) {
        folders.set(item.path, { path: item.path, name: item.name });
      } else if (PRINTABLE.test(item.path)) {
        const key = `${item.path}\n${String(item.size)}`;
        const held = files.get(key);
        if (held === undefined) {
          const seconds = item.estimatedSeconds ?? secondsInName(item.name);
          files.set(key, {
            path: item.path,
            name: item.name,
            size: item.size,
            ...(seconds === undefined ? {} : { estimatedSeconds: seconds }),
            holders: [printer.id],
          });
        } else {
          held.holders.push(printer.id);
        }
      }
    }
  });

  return {
    folders: [...folders.values()].sort((a, b) => byName(a.name, b.name)),
    files: [...files.values()].sort(
      (a, b) => byName(a.name, b.name) || a.size - b.size,
    ),
    asked: printers.length,
    silent: silent.sort(byName),
  };
};

/** Whether one printer holds the picked file, asked of the printer's own listing. */
export const presenceOf = async (
  fleet: FleetApi,
  device: string,
  file: Pick<FarmFile, 'path' | 'size'>,
  waits: Waits = DEFAULT_WAITS,
  signal?: AbortSignal,
): Promise<{ presence: FilePresence; estimatedSeconds?: number }> => {
  let listing: Listing;
  try {
    listing = await settled(fleet, device, file.path, true, waits, signal);
  } catch (err) {
    if (signal?.aborted === true) {
      throw err;
    }

    return { presence: 'unknown' };
  }

  if (listing.fault !== undefined) {
    return {
      presence: listing.fault === 'FILE_NOT_FOUND' ? 'missing' : 'unknown',
    };
  }

  if (listing.reading) {
    return { presence: 'unknown' };
  }

  if (listing.self.folder) {
    return { presence: 'missing' };
  }

  return {
    presence: listing.self.size === file.size ? 'present' : 'differs',
    ...(listing.self.estimatedSeconds === undefined
      ? {}
      : { estimatedSeconds: listing.self.estimatedSeconds }),
  };
};

const queueOf = (board: Board, device: string): Queue | undefined =>
  (board.queues ?? []).find((queue) => queue.device_id === device);

/**
 * Every printer as the plan sees it: the fleet, the queues, and whether each
 * printer holds the picked file.
 */
export const readCandidates = async (
  fleet: FleetApi,
  queues: QueueApi,
  printers: readonly Printer[],
  file: Pick<FarmFile, 'path' | 'size' | 'estimatedSeconds'>,
  waits: Waits = DEFAULT_WAITS,
  signal?: AbortSignal,
): Promise<Candidate[]> => {
  const board = await queues.readBoard(signal);

  return pooled(printers, WIDTH, async (printer): Promise<Candidate> => {
    const queue = queueOf(board, printer.id);
    const entries = queue?.entries ?? [];
    // A printer that is away is not asked: its listing is forgotten.
    const { presence } = printer.connected
      ? await presenceOf(fleet, printer.id, file, waits, signal)
      : { presence: 'unknown' as const };
    const waiting = entries.reduce(
      (sum, entry) =>
        entry.state === 'waiting'
          ? sum + (entry.estimated_seconds ?? file.estimatedSeconds ?? 0)
          : sum,
      0,
    );

    return {
      deviceId: printer.id,
      name: printer.name,
      model: printer.model,
      tags: printer.tags,
      connected: printer.connected,
      state: queue?.printer.state ?? '',
      free: queue?.printer.free ?? false,
      ready: queue?.printer.ready ?? false,
      errors: printer.errors,
      mayChange: queue?.may_change ?? false,
      queued: entries.length,
      maxWaiting: queue?.limits.max_waiting ?? 0,
      loadSeconds: (queue?.remaining_seconds ?? 0) + waiting,
      alreadyQueued: entries.some(
        (entry) => entry.path === file.path && (entry.storage ?? '') === '',
      ),
      file: presence,
    };
  });
};

/** The code a refusal carries, or a word for a failure that has none. */
export const codeOf = (err: unknown): string => {
  if (err instanceof ApiError) {
    return err.code ?? `HTTP_${String(err.status)}`;
  }

  return 'NETWORK';
};

/**
 * Puts one copy on each printer's queue. A refusal on one printer does not
 * stop the others: each printer answers for itself.
 */
export const send = async (
  queues: QueueApi,
  chosen: readonly Pick<Candidate, 'deviceId' | 'name'>[],
  path: string,
  signal?: AbortSignal,
): Promise<JobCopy[]> =>
  pooled(chosen, WIDTH, async (printer): Promise<JobCopy> => {
    try {
      const queue = await queues.addEntry(printer.deviceId, path, signal);
      // The answer is the whole queue. The copy is the newest entry of that path.
      const added = (queue.entries ?? [])
        .filter((entry) => entry.path === path)
        .sort((a, b) => b.added_at.localeCompare(a.added_at))[0];

      return added === undefined
        ? {
            deviceId: printer.deviceId,
            printer: printer.name,
            refusal: 'NOT_QUEUED',
          }
        : {
            deviceId: printer.deviceId,
            printer: printer.name,
            entryId: added.id,
          };
    } catch (err) {
      if (signal?.aborted === true) {
        throw err;
      }

      return {
        deviceId: printer.deviceId,
        printer: printer.name,
        refusal: codeOf(err),
      };
    }
  });

/**
 * The queue entry behind each copy, by entry id. A copy the queues no longer
 * name is looked for in its printer's history, one request per printer.
 */
export const readEntries = async (
  queues: QueueApi,
  copies: readonly JobCopy[],
  signal?: AbortSignal,
): Promise<Map<string, EntryView>> => {
  const found = new Map<string, EntryView>();
  const board = await queues.readBoard(signal);

  for (const queue of board.queues ?? []) {
    for (const entry of queue.entries ?? []) {
      found.set(entry.id, entry);
    }
  }

  const ended = new Set<string>();
  for (const copy of copies) {
    if (copy.entryId !== undefined && !found.has(copy.entryId)) {
      ended.add(copy.deviceId);
    }
  }

  await pooled([...ended], WIDTH, async (device) => {
    try {
      const history = await queues.readHistory(device, signal);
      for (const entry of history.history ?? []) {
        found.set(entry.id, entry);
      }
    } catch (err) {
      if (signal?.aborted === true) {
        throw err;
      }
      // A printer whose history cannot be read leaves its copies as gone.
    }
  });

  return found;
};
