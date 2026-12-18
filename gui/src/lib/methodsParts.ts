// A run's Methods is written as one run of sentences (`methodsParagraph`); on screen and in the clipboard it is read in parts:
// how the stacks were measured, the conditions, and the statistics; a depth run's measuring also apart from which of its areas
// were compared and from how a λ beyond the stack was read, so no part runs to 2,000 characters (design r3 R3-26).

/** The sentences that start a part: the full-depth areas' comparison rule, the censoring rule, the conditions' list, and the
    first sentence of the statistics. */
const PART_STARTS = /(?<=\.) (?=Full-depth areas were compared |A well-fitting λ |Conditions: |Values are reported per )/;

/** `methods` as its parts, in order; one part for a text with none of those sentences. */
export const methodsParts = (methods: string): string[] => methods.split(PART_STARTS);

/** The parts as a manuscript takes them: a blank line between each. */
export const methodsText = (methods: string): string => methodsParts(methods).join("\n\n");
