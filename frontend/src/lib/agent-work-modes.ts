import type { AgentPermissionMode } from "../../../types/git";
import {
  modeDirective,
  modeOf,
  modePermission, type WorkModeId
} from "./agent-modes";

export type { WorkModeId };

export type WorkMode = {
  id: WorkModeId;
  label: string;
  hint: string;
  /** Standing instruction for this turn, before attachments and the user's message. */
  directive: string;
  /** When set, this turn uses this permission instead of Agent settings. */
  permission: AgentPermissionMode | null;
};

function asWorkMode(id: string): WorkMode {
  const mode = modeOf(id);
  return {
    id: mode.id,
    label: mode.label,
    hint: mode.hint,
    directive: modeDirective(mode),
    permission: modePermission(mode),
  };
}

export function workModeOf(value: string | null | undefined): WorkMode {
  return asWorkMode(modeOf(value).id);
}
