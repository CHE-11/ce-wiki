type TagSettings = { autoRenameTag: boolean; autoRenameTagLanguages: string };

export function tagRenameEnabled(settings: TagSettings) {
  return settings.autoRenameTag && /[^,\s]/.test(settings.autoRenameTagLanguages);
}
