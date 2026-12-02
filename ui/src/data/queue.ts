// The routes of Prusa's Print queue module (simple-queue) this module calls,
// sent through the client the host handed over. Every request is the person
// on the page, so the core authorizes each one and the queue records who
// added a file. The shapes are written from the module's published OpenAPI
// document and name only the fields read here.
import type { Operation, Transport } from '@prusa/connect';

/** The namespace Print queue is installed under. The host derives it from the module's address. */
export const QUEUE_NAMESPACE = 'com.github.aux.prusa3d.simple-queue';

const MOUNT = `/api/v1/modules/${QUEUE_NAMESPACE}`;

export interface QueueEntry {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly storage?: string;
  readonly state: 'waiting' | 'sending' | 'printing' | 'ended';
  readonly added_at: string;
  readonly note?: string;
  readonly detail?: string;
  readonly outcome?: string;
  readonly estimated_seconds?: number;
  readonly size?: number;
}

export interface QueuePrinter {
  readonly name: string;
  readonly model: string;
  readonly state: string;
  readonly connected: boolean;
  readonly free: boolean;
  readonly ready: boolean;
}

export interface Queue {
  readonly device_id: string;
  readonly entries: readonly QueueEntry[] | null;
  readonly printer: QueuePrinter;
  readonly may_change: boolean;
  readonly starts_alone: boolean;
  readonly limits: { readonly max_waiting: number };
  readonly remaining_seconds?: number;
}

export interface Board {
  readonly queues: readonly Queue[] | null;
}

export interface History {
  readonly history: readonly QueueEntry[] | null;
}

const operations = {
  readBoard: {
    id: 'read-board',
    method: 'GET',
    path: `${MOUNT}/queues`,
    response: 'json',
    anonymous: false,
  },
  readHistory: {
    id: 'read-history',
    method: 'GET',
    path: `${MOUNT}/printers/{device}/history`,
    response: 'json',
    anonymous: false,
  },
  addEntry: {
    id: 'add-entry',
    method: 'POST',
    path: `${MOUNT}/printers/{device}/entries`,
    body: 'application/json',
    response: 'json',
    anonymous: false,
  },
  removeEntry: {
    id: 'remove-entry',
    method: 'DELETE',
    path: `${MOUNT}/printers/{device}/entries/{entry}`,
    response: 'json',
    anonymous: false,
  },
} as const satisfies Record<string, Operation>;

/** The four routes this module uses. */
export interface QueueApi {
  readBoard(signal?: AbortSignal): Promise<Board>;
  readHistory(device: string, signal?: AbortSignal): Promise<History>;
  /** Queues a file that is already on the printer, such as `usb/a.bgcode`. */
  addEntry(device: string, path: string, signal?: AbortSignal): Promise<Queue>;
  removeEntry(
    device: string,
    entry: string,
    signal?: AbortSignal,
  ): Promise<Queue>;
}

export const queueOn = (transport: Transport): QueueApi => ({
  readBoard: (signal) =>
    transport.call<Board>(operations.readBoard, {}, signal),
  readHistory: (device, signal) =>
    transport.call<History>(
      operations.readHistory,
      { path: { device } },
      signal,
    ),
  addEntry: (device, path, signal) =>
    transport.call<Queue>(
      operations.addEntry,
      { path: { device }, body: { path } },
      signal,
    ),
  removeEntry: (device, entry, signal) =>
    transport.call<Queue>(
      operations.removeEntry,
      { path: { device, entry } },
      signal,
    ),
});
