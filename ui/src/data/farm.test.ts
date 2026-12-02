import { describe, expect, it } from 'vitest';

import { type FleetApi, type Listing, presenceOf, saysMissing } from './farm';

const FILE = { path: 'usb/Clip_45m.bgcode', size: 4096 };
const WAITS = { pauseMs: 0, tries: 1 };

const refusing = (fault: string): FleetApi => ({
  printers: () => Promise.resolve([]),
  list: (_device, path): Promise<Listing> =>
    Promise.resolve({
      self: { path, name: 'Clip_45m.bgcode', folder: true, size: 0 },
      items: [],
      reading: false,
      fault,
    }),
});

describe('a printer that refuses to read the picked file', () => {
  it('lacks the file when the simulator says FILE_NOT_FOUND', async () => {
    const found = await presenceOf(
      refusing('FILE_NOT_FOUND'),
      'a',
      FILE,
      WAITS,
    );

    expect(found.presence).toBe('missing');
  });

  it('lacks the file when a real MK4S says "File not found"', async () => {
    const found = await presenceOf(
      refusing('File not found'),
      'a',
      FILE,
      WAITS,
    );

    expect(found.presence).toBe('missing');
  });

  it('is not judged on any other reason', async () => {
    const found = await presenceOf(
      refusing('core.printer/LISTING_REFUSED'),
      'a',
      FILE,
      WAITS,
    );

    expect(found.presence).toBe('unknown');
    expect(saysMissing('PRINTER_BUSY')).toBe(false);
  });
});
