import { create } from "zustand";

/** The settings groups a person has opened, by group id, for as long as the page lives: a form drawn again (the stacks of an
    experiment arriving, another stack opened, Explore then Experiment) leaves them as they were, never shut under the person's hand. */
export const useOpenGroups = create<{ open: readonly string[]; toggle: (id: string) => void }>((set) => ({
  open: [],
  toggle: (id) => set((state) => ({ open: state.open.includes(id) ? state.open.filter((x) => x !== id) : [...state.open, id] })),
}));
