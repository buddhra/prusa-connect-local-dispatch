# Dispatch: operator guide

The queue is one list that every operator shares. You add jobs: a file and how
many copies. Each printer that holds the file and is **ready** gets one copy,
and the print starts at once. The rest wait in the queue and go out as
printers become ready.

A printer is ready when it is free, its queue is empty and its bed is marked
clear: on the printer's screen, or with **Set ready** on its Queue tab.
Nothing is put behind a running print or onto a printer whose bed is not
marked clear.

**Keep this page open on at least one screen.** Waiting copies are only sent
while somebody has the page open, so a printer you mark ready starts its
next print within about 20 seconds only if a page is open.

## Add to the queue

1. Open **Dispatch** in the sidebar.
2. Under **Browse files**, tap the printer type (for example MK4S or XL).
   The page opens on the type you used last. Tapping a type always takes
   you to the top of its folders.
3. Tap a folder to open it. The path above the list starts with the printer
   type; tap any part of it to go back up. The search box finds
   files and folders by name in the folder on screen and in every folder
   below it. Under **All** it searches every printer type, and each file it
   finds says which type it is for. The first search takes a moment while
   the folders are read.
4. Each file is a card. Set **Quantity** with **+1** and **+3**, take away
   with **-1** and **-3**, or tap the number and type it. A phone shows its
   number pad.
5. Press **Dispatch** on that card. It is grey until the quantity is
   above 0. It shows the plan, and nothing is queued until you confirm
   there.

What a card says:

- **First line**: the file's name before the version, and **Dispatch**.
  Point at the name for the full file name. A file found by a search in a
  folder further down has that folder under its name, and its printer type when you searched
  under **All**.
- **Quantity**: how many copies you want.
- **Bottom line**: the version, the print time, the size, and how many
  printers of that type hold this exact file. Only those printers can get a
  copy.

A file you promoted in the last few minutes may not show yet. Press
**Refresh**. If one name shows as two rows with different sizes, the
printers hold two versions: wait for the sync to finish.

## Review queue

Nothing is sent yet. The list shows every printer for that file: Under each
name is its state and **Ready** or **Not ready**, which is whether its bed is
marked clear in Print queue.

- **Print now**: the printer is free, its bed is marked clear and its queue
  is empty, so the print starts as soon as you add.
- **Not ready**: the printer holds the file but is printing, has something
  in its queue, or its bed is not marked clear. It gets nothing now. A
  waiting copy goes to it, or to another printer, once one is ready.
- **Not needed**: it is ready, but you asked for fewer.
- Anything else is the reason it is left out, such as **File missing**,
  **Already has a file waiting**, **Needs attention** or **Not connected**.

A blue box says how many copies will wait in the queue. Press **Add to
queue** to add the job, or **Back** to change something. A quantity you set
on another card stays there until you add that file too.

## Work with the queue

Each job shows its place, its counts, and its copies with their printers.

| you want to | do this |
|---|---|
| serve a job sooner or later | **Up** or **Down**. This changes which job gets the next ready printer. Copies already on printers stay |
| print more or fewer | change the number beside the job. It cannot go below the copies that already have a printer |
| stop a job | **Cancel job**. Its waiting copies are taken off their printers. A copy that is printing finishes |
| tidy up | **Remove from list** on a finished or cancelled job |

What a copy shows:

- **Waiting to start**: it is in the printer's Print queue. This is rare
  now: a copy goes only to a ready printer, which starts it at once.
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
