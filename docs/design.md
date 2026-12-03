# Design note

## What it is

One farm queue, shared by every operator. A batch is a file that is already on
the printers and a quantity. The module gives each job to a printer through
Print queue, naming the file on the printer's own USB drive. What was checked
before building is in [spike-2026-12-02.md](spike-2026-12-02.md).

## The two halves

| half | does | never does |
|---|---|---|
| the process (`queue.go`, `routes.go`) | keeps the farm queue in `queue.json` in the module's data directory, and enforces its rules under one lock | talk to a printer or to Print queue |
| the page (`ui/`) | reads the printers' files, plans, adds jobs to Print queue as the signed-in person, and records in the farm queue what each job is doing | store a credential |

The page does the sending because Print queue takes files from people only
(`NOT_A_PERSON` for anything else). So **waiting jobs go out only while the
page is open on somebody's screen.** Every open page runs a pass every 20
seconds and after every change. A pass:

1. reads Print queue and records what each job is doing;
2. goes through the batches from the top, and for each batch that still needs
   printers, finds the printers that can take a job now;
3. for each such printer, reserves it in the farm queue, adds the file to its
   Print queue, and records the result.

The reservation is what makes two pages safe: the process refuses a second
job for a printer that holds one that has not started, and a job beyond a
batch's quantity. A reservation nobody settles is given back after two minutes.

## One file at a time

The file list only lists. Tapping a file's card opens that one file: its
quantity, which starts at zero, and under it every printer of the file's
type with what the plan does with it. A printer of another type is not
asked and not shown. The printers are asked about the file once, when it is
opened. Their state and queues are read again every five seconds while the
file is open, and the plan is made again from that and from the quantity. **Dispatch** there adds the batch. The page's state can
still plan several files in one go, in the order they were asked for, with a
printer an earlier file takes shown to a later one as **Already has a file
waiting**. The page does not offer that.

## Rules

- Nothing of a new batch is queued until the person presses **Dispatch** on
  the file's screen.
- A job goes **only to a printer that starts it at once**: the printer is
  free, nothing is in its Print queue and its bed is marked clear (Print
  queue's `ready`). Nothing is put behind a running print or onto a printer
  that is not marked ready. The job stays in the farm queue, so it goes to
  whichever printer is ready first and its order can still change.
- A printer holds **one farm job that has not started**. A printer with any
  file waiting in its Print queue gets no job.
- A printer gets a job only if it holds the exact file: the same path **and
  the same size**, asked of the printer just before sending.
- A printer of another model never gets a job, even if it holds the path.
- A printer **known to hold another filament** than the file's name asks
  for gets no job. The file's filament is the part of its name after the
  layer height (`_0.2mm_PETG_`). The printer's is what the server holds
  about its tools (`tools.tools.N.material_package_instance`). On a printer
  with several tools one matching tool is enough, since the name does not
  say which tool prints. A printer that reports no filament, and a file
  that names none, are not judged. Colour is not known to either side.
- **Printers that stand together are taken together**, so their prints are
  harvested in one visit. A printer says where it stands with the tag
  `rack: H4`: rack `H`, place 4. The `rack_order` setting names the sides of
  the room and the racks of each in order, and `shelf_size` says how many
  places make one shelf. When more printers are ready than a batch needs,
  the plan stays as near as it can to where the batch already is: the same
  shelf, then the same rack, then the same side. A batch that is nowhere yet
  starts on a side no other batch has jobs on, and of two such sides on the
  one whose first rack with a ready printer is earliest in its order. So on
  an empty farm one batch starts at the head of one side and the next at
  the head of the other. On a side the racks go in order,
  and in a rack the fuller shelf goes first. A rack no side names comes
  after those, and a printer with no rack last. This only orders the ready
  printers. No ready printer is ever held back to wait for its rack.
- Batches are served from the top. Moving a batch changes who gets the next free
  printer. It does not move jobs that are already on printers.
- A batch's quantity cannot go below the jobs that already have a printer.
- Cancelling a batch stops further jobs, and takes its waiting jobs off
  their printers. A job that prints is left to print.
- A job the Print queue refused, or that left a Print queue without
  printing, needs a printer again. A printer that refused a batch is not offered
  that batch again for ten minutes.
- **A batch with nothing left to show leaves the list by itself.** That is a
  cancelled batch once none of its jobs prints, and a batch whose every job
  printed. A batch that ended with a failed job stays until a person removes
  it or raises its quantity. An open page does the removing, on its pass.
- **A failed or cancelled print is not sent again by itself.** It counts as one
  of the batch's jobs and shows as failed. Raise the quantity to print another.
- The module never writes to or deletes from a drive.

## Who gets a job

A printer is left out, with the reason shown in the plan, when it:

| reason on screen | means |
|---|---|
| Tagged farm off | carries the tag `farm off` |
| Not connected | the server has no connection to it |
| File missing | does not hold the path |
| Another printer type | is not the model the file was picked for |
| Holds another version of this file | holds the path at another size |
| Needs attention | has an issue of severity error, or is in ATTENTION or ERROR |
| You may not change its queue | the person may not print on it |
| Already has a file waiting | a file waits in its Print queue, or the farm queue reserved it |
| Other filament | reports another filament loaded than the file's name asks for |
| Not ready | is printing, has something in its queue, or its bed is not marked clear |
| Did not answer about the file | did not answer in time, or reports no drive |

The rest are ready, and are taken by name.

## Decisions

Answered by Matthew:

| question | answer |
|---|---|
| Where the module lives | `github.com/buddhra/prusa-connect-local-dispatch` |
| One queue or one per person | One farm queue, shared and edited by all users |
| What the queue is | A real waiting queue, with reorder, change quantity and cancel |
| When jobs are sent | Only to ready printers, where the print starts at once. Changed in 0.5.0: before, a printer that was printing or not marked ready also got one file staged |
| Who may use it | Users with operator or admin access |

**Not answered yet.** Built on these defaults. Each is easy to change.

| question | default | to change it |
|---|---|---|
| Which XLs are XL+, and tag or detect? | Type is the server's `model`, and the file itself is the check. An optional tag narrows the printers | Tag the printers and pick the tag when adding a batch |
| Start by itself when the bed is clear? | Not touched. Print queue's per-printer switch decides | Turn the switch on per printer in Print queue |
| Excluded printers | The tag `farm off` | `EXCLUDE_TAG` in `ui/src/domain/plan.ts` |
| How deep a printer's queue may get | Nothing waits on a printer | `startsNow` in `ui/src/domain/plan.ts` |
| A failed print | Not sent again by itself | `counts` in `queue.go` |
| Which rack first | The `rack_order` and `shelf_size` settings, empty at install: the fullest rack first, racks not split | Settings, Extensions, Dispatch, Settings tab |

## Known limits

- **No page open, no sending.** See above. A wall screen left on the page is
  enough. Since jobs go only to ready printers, nothing is staged ahead:
  a printer marked ready with no page open stays idle until a page opens.
  Sending without any page needs the process to do the sending, either with
  a person's token (Print queue refuses a service account) or by starting
  prints through the core itself. Neither is built or tested.
- **A printer with no ready state gets nothing.** Only a Prusa printer with
  Buddy firmware can be marked ready.
- **Operator access is the server's decision.** A change takes the right to
  operate this module and Print queue. Only an administrator account was
  tested. Whether a plain operator role reaches both is to be checked on the
  home server.
- **A file deleted before its turn blocks that printer's queue.** Print queue
  keeps the entry at the head with `send_failed`. The farm queue shows the
  job as Blocked, with a button that takes it off that printer. The job
  then goes to another printer.
- **Search reads every folder below the one on screen**, one request for
  each folder and printer, because the server has no listing of a whole
  tree. It is read once, at the first search in a folder, and stops at 500
  folders. Under **All** it does this for every
  printer type in turn.
- **A ready printer starts at once.** Adding a file to a printer whose bed is
  marked clear and whose queue is empty starts the print. These are the only
  printers that get one, and the plan marks them "Print now".
- **Print queue's history is short** (10 prints per printer by default). If no
  page is open while a job prints and ten more prints end on that printer,
  the result is no longer readable and the job shows as failed.

## Not verified on real hardware

See the last section of the spike note. In short: the 103-character path limit
on MK4S, how long a folder refresh takes, whether files written over PrusaLink
show without a refresh, a non-admin account, and the install on a server the
Home Assistant integration runs, which now includes starting the process.
