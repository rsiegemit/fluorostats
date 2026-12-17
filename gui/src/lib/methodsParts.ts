// A run's Methods is written as one run of sentences (`methodsParagraph`); on screen and in the clipboard it is read in parts:
// how the stacks were measured, the conditions, and the statistics.

/** The sentences that start a part: the conditions' list, and the first sentence of the statistics. */
const PART_STARTS = /(?<=\.) (?=Conditions: |Values are reported per )/;

/** `methods` as its parts, in order; one part for a text with none of those sentences. */
export const methodsParts = (methods: string): string[] => methods.split(PART_STARTS);

/** The parts as a manuscript takes them: a blank line between each. */
export const methodsText = (methods: string): string => methodsParts(methods).join("\n\n");
