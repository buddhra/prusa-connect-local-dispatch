import { describe, expect, it } from 'vitest';

import { materialsOf, otherFilament } from './material';

const tool = (
  material: string | null,
  more: Record<string, unknown> = {},
): Record<string, unknown> => ({
  type: 'FFF_PRINT_HEAD',
  material_package_instance:
    material === null
      ? null
      : { package: { material: { abbreviation: material } } },
  ...more,
});

describe('the filament a printer holds', () => {
  it('reads the material of each tool', () => {
    expect(
      materialsOf({ tool_count: 1, tools: { '0': tool('PETG') } }),
    ).toEqual(['PETG']);
    expect(
      materialsOf({
        tool_count: 3,
        tools: {
          '0': tool('PETG'),
          '1': tool('PLA'),
          '2': tool('ASA', { enabled: false }),
        },
      }),
    ).toEqual(['PETG', 'PLA']);
  });

  it('gives nothing when no tool reports a material', () => {
    expect(materialsOf({ tool_count: 1, tools: { '0': tool(null) } })).toEqual(
      [],
    );
    expect(materialsOf(undefined)).toEqual([]);
    expect(materialsOf({})).toEqual([]);
  });

  it('refuses only a printer known to hold another filament', () => {
    expect(otherFilament('PETG', ['PLA'])).toBe(true);
    expect(otherFilament('PETG', ['PLA', 'petg'])).toBe(false);
    expect(otherFilament('PETG', [])).toBe(false);
    expect(otherFilament(undefined, ['PLA'])).toBe(false);
  });
});
