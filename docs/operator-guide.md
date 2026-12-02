# Send to farm: operator guide

The farm queue is one list that every operator shares. You add a job: a file
and how many copies. Printers that can take the file get one copy each at
once. The rest wait in the farm queue and go out as printers become free.

**Keep this page open on at least one screen.** Waiting copies are only sent
while somebody has the page open.

## Add a job

1. Open **Send to farm** in the sidebar.
2. Under **Add a job**, pick the **printer type** (for example MK4S or XL).
3. Click through the folders to the file. **Search this folder** narrows the
   list. The **On** column says how many printers of that type hold the file.
4. Press **Pick**, type the number of copies, and press **Preview the plan**.

A file you promoted in the last few minutes may not show yet. Press **Read
the printers again**. If one name shows as two rows with different sizes, the
printers hold two versions: wait for the sync to finish.

## Check the plan

Nothing is sent yet. The table shows every printer:

- **Gets a copy now**: the printer takes a copy as soon as you send.
- **Starts at once**: its bed is marked clear and its queue is empty, so the
  print starts as soon as you send.
- **Not needed**: it could take a copy, but you asked for fewer.
- Anything else is the reason it is left out, such as **File missing**,
  **Already has a file waiting**, **Needs attention** or **Not connected**.

A blue box says how many copies will wait in the farm queue. Press **Send to
farm** to add the job, or **Back** to change something.

## Work with the farm queue

Each job shows its place, its counts, and its copies with their printers.

| you want to | do this |
|---|---|
| serve a job sooner or later | **Up** or **Down**. This changes which job gets the next free printer. Copies already on printers stay |
| print more or fewer | change the number beside the job. It cannot go below the copies that already have a printer |
| stop a job | **Cancel job**. Its waiting copies are taken off their printers. A copy that is printing finishes |
| tidy up | **Remove from list** on a finished or cancelled job |

What a copy shows:

- **Waiting to start**: it is in the printer's Print queue.
- **Printing**, **Done**.
- **Failed or cancelled**: the print did not finish. It is not sent again by
  itself. Raise the job's number to print another.
- **Blocked**: the printer could not start the file, most often because the
  file was replaced by a newer version. That printer's queue is stopped until
  you press **Take off this printer**. The copy then goes to another printer.
- **Refused**: the printer's queue did not take the copy. It is tried on
  another printer.

## Good to know

- A printer takes one farm copy at a time. It starts its next file when
  someone marks the bed clear and presses Print, or by itself if that
  printer's Print queue switch allows it.
- A printer tagged `farm off` is never used.
- To see everything on one printer, open **Print queue**.
