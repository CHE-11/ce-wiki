import type { SkillEntry } from "../../../../types/workbench";
/** A skill folder plus whether it is sent with agent messages. */
export type Skill = SkillEntry & { id: string; linked?: boolean };

