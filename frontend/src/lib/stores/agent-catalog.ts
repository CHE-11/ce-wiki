import { create } from "zustand";
import type { AgentModelQuote, SessionModelCatalog } from "../../../../types/git";
import { agentAdvertisedModels, listAgentModels, probeAgentModels } from "../git-client";


type AgentCatalogState = {
  catalog: Record<string, AgentModelQuote[]>;
  probes: Map<string, SessionModelCatalog>;
  applyProbe: (found: SessionModelCatalog) => void;
  advertised: SessionModelCatalog[] | null;
  probing: string[];
  probeErrors: Record<string, string>;
  modelsLoading: boolean;
  modelsError: string | null;
  loadedOnce: boolean;
  lastOnline: boolean | null;
  ensureModels: (online: boolean, refresh?: boolean) => Promise<SessionModelCatalog[] | null>;
  probeProvider: (agent: string, showErrors?: boolean) => void;
  probeMany: (names: readonly string[], showErrors: boolean) => void;
};

function mergeAdvertised(current: SessionModelCatalog[] | null, found: SessionModelCatalog): SessionModelCatalog[] {
  return [
    found,
    ...(current ?? []).filter((row) =>
      !(row.agent === found.agent && row.session === found.session),
    ),
  ];
}

let catalogVersion = 0;
let pendingSessions: Promise<SessionModelCatalog[] | null> | null = null;
export const useAgentCatalog = create<AgentCatalogState>((set, get) => ({
  catalog: {},
  probes: new Map(),
  applyProbe: (found) => {
    set(state => ({
      probes: new Map(state.probes).set(found.agent, found),
      advertised: mergeAdvertised(state.advertised, found),
    }));
  },
  advertised: null,
  probing: [],
  probeErrors: {},
  modelsLoading: false,
  modelsError: null,
  loadedOnce: false,
  lastOnline: null,

  probeProvider: (agent, showErrors = true) => {
    get().probeMany([agent], showErrors);
  },

  probeMany: (names, showErrors) => {
    for (const agent of names) {
      if (!agent || get().probing.includes(agent)) continue;
      set((state) => {
        const nextErrors = { ...state.probeErrors };
        delete nextErrors[agent];
        return {
          probing: state.probing.includes(agent) ? state.probing : [...state.probing, agent],
          probeErrors: nextErrors,
        };
      });
      const previous = get().probes.get(agent);
      void probeAgentModels(agent)
        .then((found) => {
          // Settings may have supplied a newer result while this probe was running.
          if (get().probes.get(agent) === previous) get().applyProbe(found);
        })
        .catch((caught) => {
          if (get().probes.get(agent) !== previous) return;
          if (showErrors) {
            const message = caught instanceof Error ? caught.message : String(caught);
            set((state) => ({
              probeErrors: { ...state.probeErrors, [agent]: message },
            }));
          }
        })
        .finally(() => {
          set((state) => ({
            probing: state.probing.filter((name) => name !== agent),
          }));
        });
    }
  },

  ensureModels: (isOnline, refresh = false) => {
    const state = get();
    if (!refresh && state.loadedOnce && (state.lastOnline || !isOnline)) return pendingSessions ?? Promise.resolve(state.advertised);
    const version = ++catalogVersion;
    set({ loadedOnce: true, lastOnline: isOnline, modelsError: null });
    if (isOnline) {
      set({ modelsLoading: true });
      void listAgentModels(refresh)
        .then((groups) => {
          if (version === catalogVersion && get().catalog === state.catalog) set({ catalog: Object.fromEntries(groups.map((group) => [group.agent, group.models])) });
        })
        .catch((caught) => {
          if (version === catalogVersion && get().catalog === state.catalog) set({ modelsError: caught instanceof Error ? caught.message : String(caught) });
        })
        .finally(() => {
          if (version === catalogVersion) set({ modelsLoading: false });
        });
    } else {
      set({ modelsLoading: false });
    }

    const sessions = agentAdvertisedModels().catch(() => null);
    pendingSessions = sessions;
    void sessions.then((rows) => {
      if (pendingSessions !== sessions) return;
      pendingSessions = null;
      // Session snapshots can predate live probes, including those from Settings.
      let advertised = rows;
      for (const probe of get().probes.values()) advertised = mergeAdvertised(advertised, probe);
      set({ advertised });
    });
    return sessions;
  },

}));
