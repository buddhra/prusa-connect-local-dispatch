// The routes of this module's own process: the one queue of farm jobs every
// person shares. The shapes follow openapi.json at the repository root.
import type { Operation, Transport } from '@prusa/connect';

export type CopyState =
  'claimed' | 'queued' | 'printing' | 'done' | 'failed' | 'refused' | 'gone';

/** One print of a job's file on one printer. */
export interface SharedCopy {
  readonly id: string;
  readonly device: string;
  readonly printer: string;
  readonly state: CopyState;
  readonly entry_id?: string;
  readonly refusal?: string;
  readonly by: string;
  readonly updated_at: string;
}

/** One file to print a number of times. */
export interface SharedJob {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly size: number;
  readonly model: string;
  readonly tag?: string;
  readonly quantity: number;
  readonly estimated_seconds?: number;
  readonly state: 'open' | 'cancelled';
  readonly created_by: string;
  readonly created_at: string;
  readonly copies: readonly SharedCopy[];
  /** How many copies no printer has yet. */
  readonly remaining: number;
}

export interface SharedQueue {
  readonly rev: number;
  readonly jobs: readonly SharedJob[];
}

export interface SharedSettings {
  /**
   * The sides of the room, each a list of racks in the order printers are
   * taken from them.
   */
  readonly rack_sides: readonly (readonly string[])[];
  /** How many places make one shelf of a rack. Zero when racks are not split. */
  readonly shelf_size: number;
}

export interface NewJob {
  readonly path: string;
  readonly name: string;
  readonly size: number;
  readonly model: string;
  readonly tag?: string;
  readonly quantity: number;
  readonly estimated_seconds?: number;
}

export interface CopyChange {
  readonly state: Exclude<CopyState, 'claimed'>;
  readonly entry_id?: string;
  readonly refusal?: string;
}

/** The shared queue's routes. Every change answers the queue as it then reads. */
export interface SharedApi {
  read(signal?: AbortSignal): Promise<SharedQueue>;
  addJob(job: NewJob): Promise<SharedQueue & { job_id: string }>;
  setQuantity(job: string, quantity: number): Promise<SharedQueue>;
  move(job: string, position: number): Promise<SharedQueue>;
  cancel(job: string): Promise<SharedQueue>;
  remove(job: string): Promise<SharedQueue>;
  /** Reserves a printer for one copy. Refused when the job or the printer has none to give. */
  claim(
    job: string,
    device: string,
    printer: string,
  ): Promise<SharedQueue & { copy: SharedCopy }>;
  setCopy(job: string, copy: string, change: CopyChange): Promise<SharedQueue>;
  /** What the operator set for this module. */
  settings(signal?: AbortSignal): Promise<SharedSettings>;
}

const op = (
  id: string,
  method: Operation['method'],
  path: string,
  body = false,
): Operation => ({
  id,
  method,
  path,
  ...(body ? { body: 'application/json' as const } : {}),
  response: 'json',
  anonymous: false,
});

/** The shared queue's routes under the namespace this module was installed at. */
export const sharedOn = (
  transport: Transport,
  namespace: string,
): SharedApi => {
  const mount = `/api/v1/modules/${namespace}`;
  const ops = {
    read: op('read-queue', 'GET', `${mount}/queue`),
    settings: op('read-settings', 'GET', `${mount}/settings`),
    addJob: op('add-job', 'POST', `${mount}/jobs`, true),
    setQuantity: op('set-quantity', 'PATCH', `${mount}/jobs/{job}`, true),
    move: op('move-job', 'POST', `${mount}/jobs/{job}/move`, true),
    cancel: op('cancel-job', 'POST', `${mount}/jobs/{job}/cancel`),
    remove: op('remove-job', 'DELETE', `${mount}/jobs/{job}`),
    claim: op('claim-copy', 'POST', `${mount}/jobs/{job}/copies`, true),
    setCopy: op('set-copy', 'PATCH', `${mount}/jobs/{job}/copies/{copy}`, true),
  };

  return {
    read: (signal) => transport.call(ops.read, {}, signal),
    settings: (signal) => transport.call(ops.settings, {}, signal),
    addJob: (job) => transport.call(ops.addJob, { body: job }),
    setQuantity: (job, quantity) =>
      transport.call(ops.setQuantity, { path: { job }, body: { quantity } }),
    move: (job, position) =>
      transport.call(ops.move, { path: { job }, body: { position } }),
    cancel: (job) => transport.call(ops.cancel, { path: { job } }),
    remove: (job) => transport.call(ops.remove, { path: { job } }),
    claim: (job, device, printer) =>
      transport.call(ops.claim, { path: { job }, body: { device, printer } }),
    setCopy: (job, copy, change) =>
      transport.call(ops.setCopy, { path: { job, copy }, body: change }),
  };
};
