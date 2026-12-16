// Jobs whose result is shown where they were started (Plan sample size, opened in place
// on a result panel): they finish on screen, so they get no finish toast.

const inPlace = new Set<string>();

/** Mark a job as shown in place. */
export const markInPlace = (id: string): void => {
  inPlace.add(id);
};

/** Whether a job's result is shown where it was started. */
export const isInPlace = (id: string): boolean => inPlace.has(id);
