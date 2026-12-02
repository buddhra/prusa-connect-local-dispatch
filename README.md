# Send to farm

A module for [Prusa Connect Local](https://github.com/prusa3d/prusa-connect).
An operator picks a print file that is already on the printers, types a
quantity N, and presses **Send to farm**. One copy is queued on each of N
suitable printers, through Prusa's **Print queue** module (`simple-queue`).

- It is a page in the browser and nothing else. There is no process and no
  stored credential: every request is the signed-in person.
- It prints the file **from the printer's own USB drive** (`usb/…`). It never
  copies a file to a printer and never deletes one.
- It decides which printers get a copy. Print queue does the rest: the order,
  the bed-clear rule, the start, and the history.

Operators: read the [operator guide](docs/operator-guide.md).
Design and open decisions: [docs/design.md](docs/design.md).
What was checked before building: [docs/spike-2026-12-02.md](docs/spike-2026-12-02.md).

## What it needs

| thing | detail |
|---|---|
| Prusa Connect Local | 0.1.0-beta.2 or newer |
| Print queue | `simple-queue` 0.1.1 or newer, installed and switched on. Send to farm refuses to install without it |
| the person | may operate the printers and may use Print queue. An administrator may do both |
| the files | already on each printer's USB drive, at the same path on every printer of a type |

## Install on a server that runs inside Home Assistant

The server installs a module from a release archive. No shell on the Home
Assistant machine is needed. Two ways work; both end with **Send to farm** in
the sidebar under Extensions.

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
     "version": "0.1.0",
     "from": "https://github.com/buddhra/prusa-connect-local-dispatch/releases/download/v0.1.0/dispatch-0.1.0.tar.gz",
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
     "version": "0.1.0",
     "from": "/config/prusa_connect/dispatch-0.1.0.tar.gz",
     "approve": true
   }
   ```

The path is the one the server process sees. If the server refuses it, check
where the integration mounts `/config`.

### With a shell

Where the `prusa-connect` binary can be run, the same install is:

```bash
prusa-connect module add github.com/buddhra/prusa-connect-local-dispatch@0.1.0 -from dispatch-0.1.0.tar.gz -approve
```

### Update and remove

Installing a newer version over the old one is the update. Remove it on the
Extensions page, or with `prusa-connect module remove dispatch`. Removing it
leaves every queue as it is.

## Set up the printers

- **Type.** A file is offered for the printers of one model (`MK4S`, `XL`).
  The server reports XL and XL+ as one model, so to plan them apart, tag each
  printer (for example `XL1T`, `XL+1T`) and pick the tag on the page.
- **Keep a printer out.** Tag it `farm off`.
- **Starting by itself.** Send to farm only queues. Whether a printer starts
  the next file when its bed is marked clear is Print queue's per-printer
  switch, *Let the queue start the next file by itself*.

## Develop

The module builds against a checkout of Prusa Connect, because its packages
are not on npm yet. `PRUSA_CONNECT_REF` names the commit.

```bash
sh scripts/setup-checkout.sh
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
| `pnpm run check` in `ui/` | lint, format check, type-check and tests |
| `sh scripts/release.sh` | the same checks, then `release/dispatch-<version>.tar.gz` and its SHA-256 |
| `sh install.sh` | builds and installs into a demo server of the checkout (needs Go) |

To try it with simulated printers, run `make demo` in the checkout, install
Print queue and this module from the Extensions page or with
`POST /api/v1/modules`, and open **Send to farm**.

### Release

1. Set `version:` in `module.yaml` and `ui/package.json`, and add the changes
   to `CHANGELOG.md`.
2. Push a tag `v<version>`. The `release` workflow checks, builds and attaches
   the archive and its SHA-256 to a GitHub release.

The workflows clone `prusa3d/prusa-connect`. If that repository is not
readable from GitHub Actions, build with `sh scripts/release.sh` on a machine
that has a checkout and upload the two files by hand.

## Layout

| path | purpose |
|---|---|
| `module.yaml` | the manifest: an `asset` module with one page, which requires Print queue |
| `ui/src/domain/` | the rules, with no network: file names, the plan, job status |
| `ui/src/data/` | the requests: the fleet, each printer's files, Print queue's routes |
| `ui/src/farm-state.svelte.ts` | the page's state and its actions |
| `ui/src/page.svelte` | the page |
| `ui/src/test/fakes.ts` | a farm in memory the tests run against |

## Licence

MIT. Prusa Connect itself and Print queue are Prusa Research's, under their
own licence. This repository copies none of their code: the Print queue routes
are called through a small wrapper written here.
