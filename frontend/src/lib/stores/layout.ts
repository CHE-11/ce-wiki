import { create } from "zustand";
import { readState, writeState } from "../workspace-state";

export const useLayout = create<{ railLabels: boolean; toggleRailLabels: () => void }>((set, get) => ({
  railLabels: readState("railLabels", false),
  toggleRailLabels() {
    const railLabels = !get().railLabels;
    set({ railLabels });
    writeState("railLabels", railLabels);
  },
}));
