// The filament a printer says it has loaded, read from what the server
// holds about its tools. A printer with several tools may hold several.

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const step = (value: unknown, key: string): unknown =>
  isRecord(value) ? value[key] : undefined;

/**
 * The materials loaded in a device's tools, such as `['PETG']`, as the
 * server's `tools` field gives them. Empty when no tool reports one: nothing
 * is loaded, or the printer does not say.
 */
export const materialsOf = (tools: unknown): string[] => {
  const each = step(tools, 'tools');
  const found: string[] = [];

  for (const tool of isRecord(each) ? Object.values(each) : []) {
    if (step(tool, 'enabled') === false) {
      continue;
    }

    const material = step(
      step(
        step(step(tool, 'material_package_instance'), 'package'),
        'material',
      ),
      'abbreviation',
    );
    if (typeof material === 'string' && material.trim() !== '') {
      found.push(material.trim());
    }
  }

  return found;
};

/**
 * True when a printer is known to hold another filament than the file asks
 * for. A file that names no filament, and a printer that reports none, are
 * not judged.
 */
export const otherFilament = (
  wanted: string | undefined,
  loaded: readonly string[],
): boolean =>
  wanted !== undefined &&
  loaded.length > 0 &&
  !loaded.some((material) => material.toLowerCase() === wanted.toLowerCase());
