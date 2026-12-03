// Where a printer stands. A printer says so with one tag, `rack: H4`: the
// rack is `H` and `H4` is its place in it. A tag that ends in no number,
// `rack: north`, names the rack alone.
//
// Racks stand in sides of the room, and a rack has shelves. Both are the
// operator's to say: the sides as lists of racks, a shelf as a count of
// places. Places 1 to 3 are the first shelf of a rack whose shelves hold 3.

/** A printer's rack, and its place as the tag wrote it. */
export interface Place {
  readonly rack: string;
  readonly id: string;
  /** The number the place ends in. Undefined when the tag names the rack alone. */
  readonly number: number | undefined;
}

/** How the operator laid the racks out. */
export interface Layout {
  /**
   * The sides of the room, each a list of racks in the order printers are
   * taken from them. One side is one plain order.
   */
  readonly sides: readonly (readonly string[])[];
  /** How many places make one shelf. Zero when a rack is not split. */
  readonly shelfSize: number;
}

export const NO_LAYOUT: Layout = { sides: [], shelfSize: 0 };

const RACK_TAG = /^rack\s*:\s*(\S.*)$/iu;
const PLACE_NUMBER = /\s*(\d+)$/u;

/** True for the tag that says where a printer stands. */
export const isRackTag = (tag: string): boolean => RACK_TAG.test(tag.trim());

/** Where a printer stands, from its tags. Undefined when no tag says. */
export const placeOf = (tags: readonly string[]): Place | undefined => {
  for (const tag of tags) {
    const id = RACK_TAG.exec(tag.trim())?.[1]?.trim();
    if (id !== undefined) {
      const digits = PLACE_NUMBER.exec(id)?.[1];
      const rack = id.replace(PLACE_NUMBER, '');

      // A tag that is a number and nothing else names a rack, not a place.
      return rack === '' || digits === undefined
        ? { rack: id, id, number: undefined }
        : { rack, id, number: Number(digits) };
    }
  }

  return undefined;
};

/** True when two rack names are the same rack. */
export const sameRack = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The shelf a place is on, counted from 1. Zero when racks are not split. */
export const shelfOf = (place: Place, layout: Layout): number =>
  layout.shelfSize > 0 && place.number !== undefined && place.number > 0
    ? Math.ceil(place.number / layout.shelfSize)
    : 0;

/** Which side a rack stands on. Undefined when no side names it. */
export const sideOf = (rack: string, layout: Layout): number | undefined => {
  const at = layout.sides.findIndex((side) =>
    side.some((name) => sameRack(name, rack)),
  );

  return at === -1 ? undefined : at;
};

/** A rack's turn within its side. */
export const rackTurn = (rack: string, layout: Layout): number => {
  const side = sideOf(rack, layout);

  return side === undefined
    ? 0
    : (layout.sides[side] ?? []).findIndex((name) => sameRack(name, rack));
};
