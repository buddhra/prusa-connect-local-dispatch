# Changelog

## 0.8.0

- Printers that stand together are taken together. A printer says where it
  stands with the tag `rack: H4`. Two new settings say how the room is laid
  out: **Rack order** names the sides of the room and their racks in order,
  and **Shelf size** splits a rack into shelves. A batch starts at the head
  of a side and stays on its shelf, its rack and its side while they have a
  ready printer. An opened file shows each printer's place.
- The rack tags are not offered under **Only printers tagged**.

## 0.7.9

- A printer that refuses to list its files, as one in an error state does,
  is named in the line of printers that did not answer.
- A batch that ended with a failed job is marked **Failed**, where it said
  **Finished**.
- A batch of one says "1 job".

## 0.7.8

- The release archive holds Prusa Connect's licence as
  `LICENSE.prusa-connect`, since the binaries and the bundle hold its code.
- The copyright holder is Matthew Budraitis.

## 0.7.7

- A cancelled batch leaves the list at once, or when its last printing job
  ends. A batch whose every job printed leaves by itself too. A batch that
  ended with a failed job stays, so the failure is seen.

## 0.7.6

- On a phone a row of the queue gives its name and counts the full width,
  and its controls stand in one row under them.
- **Up** and **Down** have a button's background, and the number in the
  row's box is centred.

## 0.7.5

- Each print is called a job on screen, where it was a copy. The docs call a
  row of the queue, a file and its quantity, a batch. The row's button is
  **Cancel**, where it was **Cancel job**.
- The green note after adding is gone. The new row at the top of the queue
  says the same.

## 0.7.4

- On a wide screen an opened file shows two columns: the file, its quantity
  and Dispatch in a narrow panel at the left that stays in place, and the
  printers beside it.
- Each printer is a small card with its name, filament and state together.
  The cards stand two or three across on a wide screen.
- The quantity's step buttons are as wide as their text and its padding, and
  the gaps between the count, the steps and Dispatch are equal.

## 0.7.3

- Folders are listed one under another, as a printer lists them on its own
  screen. Before, they sat two or three across on a wide screen.

## 0.7.2

- On a file's screen the **Dispatch** button sits right under the quantity,
  above the printers, so a long printer list never has to be scrolled to
  reach it. It is as wide as the quantity row, says only "Dispatch", and
  is a grey button until a quantity is set.
- The quantity has **-2** and **+2** steps as well.
- Icons, the same set Prusa Connect draws: a folder on each folder row with
  an arrow at its end, an arrow on **Back to files**, and a refresh icon on
  **Refresh**. The module now carries the icon package itself
  (`@lucide/svelte` 1.58.0, the version the component library uses).

## 0.7.1

- An opened file follows its printers: a printer marked ready shows as
  available within about five seconds, without going back and opening the
  file again. In 0.7.0 the list stayed as it was when the file was opened.
- File cards are drawn like the printer cards on the Overview: the type
  small and grey, the filament as a chip, the name in bold, one quiet line
  of version, time and size, and a thin bar for how many printers hold the
  file. The name is the only bold thing on a card, and more cards fit
  across a wide screen. The labelled columns stay on the file's own screen.
- The **Availability** column is named **Loaded on**: it counts the
  printers that hold the file. A printer row names its filament as
  "Filament: PETG", so "loaded" means one thing on the page.
- Before a quantity is set, a printer that would start at once shows only
  its own READY state. In 0.7.0 it read "Ready" twice.

## 0.7.0

Labelled columns, and a clearer file screen.

- A file's details are six labelled columns: Type, Filament, Version, Time,
  Size and Availability. Filament is read from the file's name.
- An opened file starts at a quantity of 0. Until a quantity is set, each
  printer that would start at once shows **Ready**.
- The printer list shows only printers of the file's type.
- A printer that says it has another filament loaded than the one in the
  file's name gets no copy and shows **Other filament**. A printer that
  reports no filament is not held back. Each printer row shows what it has
  loaded. Colour is not checked.
- A printer says **Not ready** in one place, its chip. The small line under
  the name is gone.

## 0.6.0

A file is opened before anything is set on it.

- **Browse files** is a plain list of file cards. The quantity buttons and
  the Dispatch button are gone from the cards, so the list no longer looks
  as if several files could be set at once.
- Tapping a card opens that file on one screen: its quantity, starting at
  1, and the printers below it, which change as the quantity changes.
  **Dispatch** and the number adds the job. **Back to files** returns to
  the list.
- The separate **Review queue** step is gone.

## 0.5.0

A print goes only to a printer that is ready.

- A printer gets a copy only when it is free, its queue is empty and its bed
  is marked clear, so every print sent starts at once. Before, a printer
  that was printing or not marked ready also got one file put on its queue.
- The other copies stay in the farm queue and go to whichever printer is
  ready first.
- In **Review queue** a printer that holds the file but is not ready shows
  **Not ready**. **Print when ready** is gone.
- A printer marked ready gets its next print only while a Dispatch page is
  open somewhere.

## 0.4.0

The page fits a phone, and a file is added from its own card.

- Each file is a card: the name with a **Dispatch** button, then the
  quantity, then along the bottom its version, print time, size and how
  many printers hold it. Nothing scrolls sideways. On a wide screen the cards sit two or
  three across.
- The quantity is set on the card with -3, -1, +1 and +3, or typed into the
  box, where a phone shows its number pad. The number is large and bold. A
  step that would go below 0 is off, so -3 needs at least 3. The pop-up
  picker is gone.
- **Dispatch** is grey until the quantity is above 0. It previews the
  plan for that one file. The list of several files and its combined preview
  are gone.
- The section is headed **Browse files**. It has the search box first, then
  a button for each printer type and **All**. The printer type selector is
  gone. The page opens on the type you looked at last.
- Search covers the folder on screen and every folder below it. Under
  **All** it covers every printer type, and each file found says its type.
  A file found further down says which folder it is in.
- The folder path is a row of links, starting with the printer type, as on
  the server's own Files page. **Refresh** has the printers read their files
  again.
- The search box, the type buttons, the folder path, the loading and empty
  states and the status chips are the server's own components, so the page
  looks like the rest of Prusa Connect.
- Folders are full-width rows.
- The plan and the copies of a job are stacked rows instead of tables.

## 0.3.1

- The six step buttons of the quantity picker sit in one row. In 0.3.0 they
  were stacked, one under another.

## 0.3.0

The page is renamed and adding is quicker.

- The module is now called **Dispatch** in the sidebar and on the page.
- Every file row has a quantity. Tap it for a picker with -6, -3, -1, +1, +3
  and +6 buttons and a number pad. Set a quantity on as many files as you
  like, then preview one plan for all of them. Each file becomes its own job, in the order you asked for them.
- The File column shows the part of the name before the version. The full
  name shows when you point at it. Version, print time and size keep their
  own columns.
- The queue no longer has a heading and an introduction, and is hidden while
  it is empty.
- A printer that does not hold the picked file now shows **File missing**. A
  real MK4S reports a missing file as "File not found", which the page read
  as **Did not answer about the file**. The printer was left out either way.

## 0.2.1

- Installs beside Print queue 0.1.0, the newest release the marketplace
  offers. 0.2.0 asked for 0.1.1, which only a server built from source has,
  so a marketplace server refused the install. The page calls four Print
  queue routes, and 0.1.0 publishes all four.

## 0.2.0

One farm queue that every operator shares.

- A job is a file and a quantity. Each printer that can take the file gets one
  copy at once. The rest wait in the farm queue and go out as printers become
  free, while the page is open on somebody's screen.
- Everyone sees the same queue and may move a job up or down, change its
  quantity, or cancel it.
- A printer holds one farm copy that has not started.
- The module now has a small process that keeps the queue in its data
  directory. Installing it grants that directory.
- A job may now be for more copies than there are printers.
- The per-account job list of 0.1.0 is gone. Jobs sent with 0.1.0 stay in
  Print queue and are not shown in the farm queue.

## 0.1.0

First version.

- Browse the print files already on the printers' USB drives, by printer type.
- Type a quantity, preview which printers get a copy and why the others do not.
- Queue one copy per chosen printer on Print queue (`simple-queue`), printed from the printer's own drive.
