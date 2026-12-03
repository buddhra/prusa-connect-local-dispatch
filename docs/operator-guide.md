# Dispatch: operator guide

The queue is one list that every operator shares. You add batches: a file and how
many jobs. Each printer that holds the file and is **ready** gets one job,
and the print starts at once. The rest wait in the queue and go out as
printers become ready.

A printer is ready when it is free, its queue is empty and its bed is marked
clear: on the printer's screen, or with **Set ready** on its Queue tab.
Nothing is put behind a running print or onto a printer whose bed is not
marked clear.

**Keep this page open on at least one screen.** Waiting jobs are only sent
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
4. Each file is a card, drawn like a printer on the Overview: the printer
   type small and grey, the filament as a chip, the file's name in bold,
   then a quiet line with its version, print time and size. **Loaded on**
   and the bar under it say how many printers of that type hold this exact
   file; the bar is green when all of them do. Tap the card to open the
   file. The file's own screen shows the same details with labels.

A file you promoted in the last few minutes may not show yet. Press
**Refresh**. If one name shows as two rows with different sizes, the
printers hold two versions: wait for the sync to finish.

## The file's screen

The list gives way to the one file you tapped. Nothing is sent yet.

1. Set **Quantity** with **+1**, **+2** and **+3**, take away with **-1**,
   **-2** and **-3**, or tap the number and type it. A phone shows its number pad. It
   starts at 0.
2. Read **Printers**. It lists the printers of the file's type, and changes
   as you change the quantity. Printers of another type cannot print the
   file and are not listed. Under each name is the filament the printer
   says it has loaded.
3. Press **Dispatch**, right under the quantity, to add the batch. It is grey until you set a quantity. **Back to files**
   leaves without adding anything.

What a printer shows:

- **READY** alone: before you set a quantity, a printer that would start a
  print at once shows only its own READY state.
- **Print now**: the printer is free, its bed is marked clear and its queue
  is empty, so the print starts as soon as you add.
- **Not ready**: the printer holds the file but is printing, has something
  in its queue, or its bed is not marked clear. It gets nothing now. A
  waiting job goes to it, or to another printer, once one is ready.
- **Not needed**: it is ready, but you asked for fewer.
- **Other filament**: the printer says it has another filament loaded than
  the one in the file's name, for example PLA for a PETG file. It gets no
  job until the right filament is loaded. A printer that reports no
  filament is not held back by this, and neither is a file whose name does
  not say its filament. Colour is not checked.
- Anything else is the reason it is left out, such as **File missing**,
  **Already has a file waiting**, **Needs attention** or **Not connected**.

A blue box says how many jobs will wait in the queue. The list follows
the printers while the file is open: a printer you mark ready shows as
available within about five seconds. Which printers hold the file is asked
once, when you open it.

## Work with the queue

Each batch shows its place, its counts, and its jobs with their printers.

| you want to | do this |
|---|---|
| serve a batch sooner or later | **Up** or **Down**. This changes which batch gets the next ready printer. Jobs already on printers stay |
| print more or fewer | change the number beside the batch. It cannot go below the jobs that already have a printer |
| stop a batch | **Cancel**. Its waiting jobs are taken off their printers. A job that is printing finishes |
| tidy up | nothing to do for most. A cancelled batch, and one whose every job printed, leave the list by themselves. A batch that ended with a failed job stays until you raise its number or press **Remove from list** |

What a job shows:

- **Waiting to start**: it is in the printer's Print queue. This is rare
  now: a job goes only to a ready printer, which starts it at once.
- **Printing**, **Done**.
- **Failed or cancelled**: the print did not finish. It is not sent again by
  itself. Raise the batch's number to print another.
- **Blocked**: the printer could not start the file, most often because the
  file was replaced by a newer version. That printer's queue is stopped until
  you press **Take off this printer**. The job then goes to another printer.
- **Refused**: the printer's queue did not take the job. It is tried on
  another printer.

## Good to know

- A printer takes one farm job at a time. It starts its next file when
  someone marks the bed clear and presses Print, or by itself if that
  printer's Print queue switch allows it.
- A printer tagged `farm off` is never used.
- To see everything on one printer, open **Print queue**.

## Racks

Dispatch takes printers that stand together before it spreads a batch over
the room, so one batch is harvested in one visit.

- **Say where each printer stands** with a tag on the printer: `rack: H4`
  means rack H, place 4. Without the tag a printer is taken after every
  printer that has one.
- **Say how the room is laid out** under Settings, Extensions, Dispatch, on
  the Settings tab:
  - **Rack order**: the racks in the order printers are taken from them,
    with commas between. A semicolon parts the sides of the room. For a
    window between racks H and I, with the racks running away from it on
    both sides: `H, G, F, E, D, C, B, A; I, J, K, L, M, N, O`.
  - **Shelf size**: how many places make one shelf. With 3, places 1 to 3
    are the top shelf and 4 to 6 the bottom one. With 0 a rack is not split.

What a batch then does:

- It starts at the head of a side that no other batch is printing on, and
  stays on that side while the side has a ready printer. On an empty farm
  the first batch starts in H and the next one in I, even when H still has
  ready printers. With batches on both sides, a new one starts in the
  nearest rack that has a ready printer.
- In a rack it fills one shelf before the other, the fuller shelf first.
- Once it has jobs somewhere, it takes the same shelf first, then the same
  rack, then the same side.
- A rack the order does not name comes after those it names.

This only decides between printers that are ready. A ready printer is never
left idle to wait for its rack or its side. An opened file shows each
printer's place beside its filament.
