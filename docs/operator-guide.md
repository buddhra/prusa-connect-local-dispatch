# Send to farm: operator guide

Send to farm prints one file on several printers, one copy per printer. You
pick the file and the number. It picks the printers and shows you its plan
before anything is sent.

## 1. Pick a file

1. Open **Send to farm** in the sidebar.
2. Pick the **printer type** (for example MK4S or XL).
3. Click through the folders to the file. **Search this folder** narrows the
   list. The **On** column says how many printers of that type hold the file.
4. Press **Pick** on the file.

A file you promoted in the last few minutes may not show yet. Press **Read
the printers again**.

If one name shows as two rows with different sizes, the printers hold two
versions. Wait for the sync to finish, then read the printers again.

## 2. Set the quantity

Type how many copies you want. Each copy goes to a different printer. Press
**Preview the plan**.

## 3. Check the plan

Nothing is sent yet. The table shows every printer:

- **Gets a copy**: this printer is chosen. Idle printers with an empty queue
  come first, then the printers with the least work ahead.
- **Starts at once**: this printer's bed is marked clear and its queue is
  empty, so the print starts as soon as you send.
- **Not needed**: it could take a copy, but you asked for fewer.
- Anything else is the reason the printer is left out, such as **File
  missing**, **Needs attention** or **Not connected**.

If fewer printers can take the file than you asked for, a yellow box says how
many copies have no printer. Only the copies that fit are sent.

Press **Send to farm** to queue the copies, or **Back** to change something.

## 4. Read the result

Each printer shows **Added to its queue** or **Refused** with a code. A
refusal on one printer does not stop the others. If any were refused, press
**Plan the refused copies on other printers** and check that plan the same
way.

## Follow the job

**Your farm jobs** at the bottom lists what you sent and what each copy is
doing: Waiting, Sending, Printing, Done, or Failed.

- **Blocked** means the printer could not start the file, most often because
  the file was replaced by a newer version before its turn. That printer's
  queue is stopped until someone acts. Press **Remove from queue**, then send
  the current file again.
- **Remove from queue** takes a waiting copy off its printer.
- **Forget this job** only removes it from this list. The queues keep
  whatever was queued.

## Good to know

- A printer starts its next file when someone marks the bed clear and presses
  Print, or by itself if that printer's Print queue switch allows it. Send to
  farm does not change this.
- A printer tagged `farm off` is never used.
- The list shows your own jobs. To see everything on every printer, open
  **Print queue**.
