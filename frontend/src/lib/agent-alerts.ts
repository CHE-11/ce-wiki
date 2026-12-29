import type { AgentAlertRule, AgentAlerts, AgentSoundId } from "../../../types/git";

export const AGENT_SOUNDS: { id: AgentSoundId; label: string }[] = [
  { id: "none", label: "None" },
  { id: "chime", label: "Chime" },
  { id: "bell", label: "Bell" },
  { id: "pop", label: "Pop" },
  { id: "ding", label: "Ding" },
  { id: "soft", label: "Soft" },
  { id: "knock", label: "Knock" },
  { id: "alert", label: "Alert" },
];

export const DEFAULT_AGENT_ALERTS: AgentAlerts = {
  whenBackground: true,
  done: { sound: "chime", notify: true },
  approval: { sound: "bell", notify: true },
  attention: { sound: "bell", notify: true },
  failure: { sound: "alert", notify: true },
  cancelled: { sound: "none", notify: false },
};

const SOUND_IDS = new Set<string>(AGENT_SOUNDS.map((sound) => sound.id));

export function isAgentSound(value: string | null | undefined): value is AgentSoundId {
  return typeof value === "string" && SOUND_IDS.has(value);
}

function normalizeRule(value: Partial<AgentAlertRule> | null | undefined, fallback: AgentAlertRule): AgentAlertRule {
  return {
    sound: isAgentSound(value?.sound) ? value.sound : fallback.sound,
    notify: typeof value?.notify === "boolean" ? value.notify : fallback.notify,
  };
}

/** Fills anything an older settings file left out, and drops a sound name this build does not know. */
export function normalizeAgentAlerts(value: Partial<AgentAlerts> | null | undefined): AgentAlerts {
  return {
    whenBackground: typeof value?.whenBackground === "boolean" ? value.whenBackground : DEFAULT_AGENT_ALERTS.whenBackground,
    done: normalizeRule(value?.done, DEFAULT_AGENT_ALERTS.done),
    approval: normalizeRule(value?.approval, DEFAULT_AGENT_ALERTS.approval),
    attention: normalizeRule(value?.attention, DEFAULT_AGENT_ALERTS.attention),
    failure: normalizeRule(value?.failure, DEFAULT_AGENT_ALERTS.failure),
    cancelled: normalizeRule(value?.cancelled, DEFAULT_AGENT_ALERTS.cancelled),
  };
}

