// Where focus goes after a stack is opened from somewhere that goes away (the Library, the
// palette, a Home card): to the stack's image, the place the user asked to go, never the page.

let pending = false;

/** Ask the viewer to take focus once the stack it is about to show is on screen. */
export const focusStageNext = () => {
  pending = true;
};

/** Whether a focus was asked for since the last call: the viewer takes it once. */
export const takeStageFocus = (): boolean => {
  const was = pending;
  pending = false;
  return was;
};
