# Dispatch

A module for [Prusa Connect Local](https://github.com/prusa3d/prusa-connect).
It keeps **one farm queue that every operator shares**. An operator picks a
print file that is already on the printers and sets a quantity. Each printer
that holds the file and is ready (free, queue empty, bed marked clear) gets
one job, which starts at once, through Prusa's **Print queue** module
(`simple-queue`). The other jobs wait in the farm queue and go out as
printers become ready.

- Everyone sees the same queue and may reorder it, change a batch's quantity,
  or cancel a batch.
- It prints the file **from the printer's own USB drive** (`usb/…`). It never
  copies a file to a printer and never deletes one.
- A printer holds one farm job that has not started. The rest stays in the
  farm queue, where order and quantity can still change.
- It has two halves. A small process keeps the shared queue in one file. The
  page plans and sends, as the signed-in person. No credential is stored.
- **Waiting jobs go out only while the page is open on somebody's screen.**
  Print queue takes files from people only, so the process cannot send by
  itself.

Operators: read the [operator guide](docs/operator-guide.md).
Design and open decisions: [docs/design.md](docs/design.md).
What was checked before building: [docs/spike-2026-12-02.md](docs/spike-2026-12-02.md).

## What it needs

| thing | detail |
|---|---|
| Prusa Connect Local | 0.1.0-beta.2 or newer |
| Print queue | `simple-queue` 0.1.0 or newer, installed and switched on. Dispatch refuses to install without it |
| the person | may operate the printers, and may use Print queue and Dispatch. An administrator may do all three |
| the files | already on each printer's USB drive, at the same path on every printer of a type |

## Install on a server that runs inside Home Assistant

The server installs a module from a release archive. No shell on the Home
Assistant machine is needed. Two ways work; both end with **Dispatch** in
the sidebar under Extensions. Before 0.3.0 the page was named Send to farm.

These steps were run against a demo server. They have **not** yet been run on
a server the Home Assistant integration manages.

### A. From the GitHub release (the server downloads it)

1. Open the release on GitHub and copy two things: the address of
   `dispatch-<version>.tar.gz` and the SHA-256 in
   `dispatch-<version>.tar.gz.sha256`.
2. Sign in to Connect as an administrator. Open `/docs`, find
   **install-module** (`POST /api/v1/modules`), and send:

   ```json
   {
     "module": "github.com/buddhra/prusa-connect-local-dispatch",
     "version": "0.7.7",
     "from": "https://github.com/buddhra/prusa-connect-local-dispatch/releases/download/v0.7.7/dispatch-0.7.7.tar.gz",
     "sha256": "<the 64 hex digits>",
     "approve": true
   }
   ```

The server only downloads over https, and never from the local network. The
repository has to be public for this, or use way B.

### B. From a file on the Home Assistant machine

1. Download `dispatch-<version>.tar.gz` and put it under
   `/config/prusa_connect/` with the File editor, Samba or the Studio Code
   Server add-on.
2. Send the same request with the file's path and no `sha256`:

   ```json
   {
     "module": "github.com/buddhra/prusa-connect-local-dispatch",
     "version": "0.7.7",
     "from": "/config/prusa_connect/dispatch-0.7.7.tar.gz",
     "approve": true
   }
   ```

The path is the one the server process sees. If the server refuses it, check
where the integration mounts `/config`.

### With a shell

Where the `prusa-connect` binary can be run, the same install is:

```bash
prusa-connect module add github.com/buddhra/prusa-connect-local-dispatch@0.7.7 -from dispatch-0.7.7.tar.gz -approve
```

### Update and remove

Installing a newer version over the old one is the update. Remove it on the
Extensions page, or with `prusa-connect module remove dispatch`. Removing it
leaves every printer's queue as it is, and keeps the farm queue's file in the
module's data directory.

With `approve`, the install grants the module one data directory, which is
where the farm queue is kept. It asks for no permission on any printer.

## Set up the printers

- **Type.** A file is offered for the printers of one model (`MK4S`, `XL`).
  The server reports XL and XL+ as one model, so to plan them apart, tag each
  printer (for example `XL1T`, `XL+1T`) and pick the tag on the page.
- **Keep a printer out.** Tag it `farm off`.
- **Starting by itself.** Dispatch only queues. Whether a printer starts
  the next file when its bed is marked clear is Print queue's per-printer
  switch, *Let the queue start the next file by itself*.
- **Who may use it.** Reading the queue takes the right to view the module,
  and every change takes the right to operate it. The server decides both,
  the same way it does for Print queue.

## Develop

The module builds against a checkout of Prusa Connect, because its packages
are not on npm yet. `PRUSA_CONNECT_REF` names the commit.

```bash
sh scripts/setup-checkout.sh
```

```bash
go test .
```

```bash
cd ui && pnpm install && pnpm run check
```

```bash
sh scripts/release.sh
```

| command | does |
|---|---|
| `sh scripts/setup-checkout.sh` | clones Prusa Connect into `.prusa-connect` and builds its two packages. `CHECKOUT=/path` links one you already have |
| `go test .` | the tests of the process: the queue's rules and its routes |
| `pnpm run check` in `ui/` | lint, format check, type-check and tests of the page |
| `sh scripts/release.sh` | every check of both halves, then `release/dispatch-<version>.tar.gz` and its SHA-256, with binaries for linux amd64 and arm64 |
| `sh install.sh` | builds and installs into a demo server of the checkout (needs Go) |

To try it with simulated printers, run `make demo` in the checkout, install
Print queue and this module from the Extensions page or with
`POST /api/v1/modules`, and open **Dispatch**.

### Release

1. Set the version in `module.yaml`, `main.go`, `openapi.json` and
   `ui/package.json`, and add the changes
   to `CHANGELOG.md`.
2. On GitHub, open **Actions**, pick **release**, and press **Run workflow**
   on `main`. It checks, builds, creates the tag `v<version>` and attaches the
   archive and its SHA-256 to a GitHub release. Pushing the tag by hand does
   the same.

The workflows clone `prusa3d/prusa-connect`. If that repository is not
readable from GitHub Actions, build with `sh scripts/release.sh` on a machine
that has a checkout and upload the two files by hand.

## Layout

| path | purpose |
|---|---|
| `module.yaml` | the manifest: a process and a page, which require Print queue and a data directory |
| `queue.go` | the shared queue: its rules, and the file it is kept in |
| `routes.go`, `faults.go`, `openapi.json` | the routes of the process, their refusal codes and their description |
| `ui/src/domain/` | the rules of the page, with no network: file names and the plan |
| `ui/src/data/dispatch.ts` | the dispatcher: records what jobs are doing and gives waiting jobs to ready printers |
| `ui/src/data/` | the requests: the fleet, each printer's files, Print queue's routes, the shared queue's routes |
| `ui/src/farm-state.svelte.ts` | the page's state and its actions |
| `ui/src/page.svelte` | the page |
| `ui/src/test/fakes.ts` | a farm and a shared queue in memory the tests run against |

## Licence

The source in this repository is MIT, see [LICENSE](LICENSE). It holds none
of Prusa's code: the Print queue routes are called through a small wrapper
written here.

A release archive is another matter. It is built against Prusa Connect, so
it also holds code of Prusa Research: the Go binaries are compiled with the
Prusa Connect SDK, and the page's bundle has Prusa's component library
compiled in. That code stays under Prusa Connect's own licence, the Open
Community License v1.1 with its Micro Business, Software Specific Use and
Software Attribution add-ons. Its text is in the archive as
`LICENSE.prusa-connect`, beside this module's `LICENSE`. Prusa Connect itself
and Print queue are Prusa Research's, under that same licence.
