# Changelog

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
