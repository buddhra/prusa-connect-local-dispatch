# Design note

## What v1 is

A browser-only module. It plans which printers get a copy and puts one entry
on each chosen printer's Print queue, naming the file on the printer's own USB
drive. The reasons, and what was checked first, are in
[spike-2026-12-02.md](spike-2026-12-02.md).

## Rules the code holds

- Nothing is queued until the person presses **Send to farm** on the plan.
  What is queued is the plan on screen, printer for printer.
- One copy per printer per job. A printer whose queue already holds the file
  gets no copy.
- A printer gets a copy only if it holds the exact file: the same path **and
  the same size**. Two printers with different sizes under one path hold two
  different files, and the file list shows them as two rows.
- The file is looked for on every printer just before the plan is shown, with
  a fresh read. The refusal code of Print queue is not used for this.
- A printer of another model never gets a copy, even if it holds the path.
- A refusal on one printer does not stop the others.
- The module sends four kinds of request: read the fleet, read a printer's
  file listing, read the queues, add or remove a queue entry. It has no call
  that writes to or deletes from a drive.

## Who gets a copy

A printer is left out, with the reason shown, when it:

| reason on screen | means |
|---|---|
| Tagged farm off | carries the tag `farm off` |
| Not connected | the server has no connection to it |
| File missing | does not hold the path |
| Another printer type | is not the model the file was picked for |
| Holds another version of this file | holds the path at another size |
| Did not answer about the file | did not answer in time, or reports no drive |
| Needs attention | has an issue of severity error, or is in ATTENTION or ERROR |
| You may not change its queue | the person may not print on it |
| Already has this file in its queue | one copy per printer |
| Queue is full | Print queue's limit, 30 by default |

The rest are ranked: free printers with an empty queue first, then the least
work ahead (the running print's time left plus the waiting files' times), then
the shortest queue, then the name.

## Decisions

Answered by Matthew:

| question | answer |
|---|---|
| Where the module lives | `github.com/buddhra/prusa-connect-local-dispatch` |

**Not answered yet.** v1 is built on these defaults. Each is easy to change.

| question | default built into v1 | to change it |
|---|---|---|
| Q1. Which XLs are XL+, and tag or detect? | Type is the server's `model`, and the file itself is the check: a printer gets a copy only if it holds the exact file. An optional tag narrows the printers | Tag the printers and pick the tag, or make a tag the source of truth in `domain/plan.ts` |
| Q2. Start by itself when the bed is clear? | Not touched. Print queue's per-printer switch decides | Turn the switch on per printer in Print queue |
| Q3. N larger than the eligible printers | (a): queue what fits and show the shortfall | (b) is a change to `makePlan`. (c) needs a module with a process |
| Q4. Excluded printers | The tag `farm off` | `EXCLUDE_TAG` in `domain/plan.ts` |
| Q5. Who uses it | Anyone who may operate the printers and use Print queue. Only an administrator account was tested | Test a staff account on the home server |

## Known limits of v1

- **Jobs are kept per account**, in the module's store. Another person does
  not see your jobs. The queues themselves are shared and show everything.
- **A job is a record of what was queued.** If someone removes or moves an
  entry in Print queue, the job shows the copy as waiting, or as no longer in
  the queue. Nothing is re-planned.
- **A file deleted before its turn blocks that printer's queue.** Print queue
  keeps the entry at the head with `send_failed`. The job list shows it as
  Blocked with a Remove button. Nothing is skipped silently.
- **Search covers the folder on screen**, not the whole tree. There is no
  recursive listing on the server.
- **Print time** comes from the printer's own reading of the file when the
  server has it, else from `_<h>h<m>m` in the name, else it is blank and the
  file counts as zero work in the ranking.
- **A ready printer starts at once.** Adding a file to a printer whose bed is
  marked clear and whose queue is empty starts the print. The plan marks these
  printers "Starts at once".

## Not verified on real hardware

See the last section of the spike note. In short: the 103-character path limit
on MK4S, how long a folder refresh takes, whether files written over PrusaLink
show without a refresh, a non-admin account, and the install on a server the
Home Assistant integration runs.
