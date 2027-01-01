import type { VaultSettings } from "@/lib/wiki-vault";

export function wikiSidebarMetrics({ sidebarFontSize, sidebarRowHeight }: VaultSettings) {
  return {
    iconSize: sidebarFontSize + 1,
    // Keep the requested height so shrinking the font restores compact rows.
    rowHeight: Math.max(sidebarRowHeight, sidebarFontSize + 4),
  };
}

export const wikiFonts = {
  default: undefined,
  sans: 'system-ui, sans-serif',
  serif: 'Georgia, Cambria, serif',
  mono: '"JetBrains Mono Variable", "Cascadia Code", monospace',
};

export const moduleKeywords = "panels navigation icons show hide reorder enable disable";

function linkOptions(prefix: string, labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => ({ id: prefix + "-" + value, value, label }));
}

const linkStyles: Record<VaultSettings["internalLinkStyle"], string> = {
  default: "Default", underlined: "Underlined", bold: "Bold", highlighted: "Highlighted", plain: "Plain text",
};
const linkIcons: Record<VaultSettings["internalLinkIcon"], string> = {
  none: "No icon", external: "Arrow out", link: "Chain", globe: "Globe", note: "Note",
};

export const wikiSettingsSections = [
  {
    id: "vault",
    title: "Vault",
    fields: [
      { id: "open-vault", key: "openVault", label: "Add vault", action: true, keywords: "open switch recent vaults current name folder path location" },
    ],
  },
  {
    id: "app",
    title: "App",
    fields: [
      { id: "check-updates", key: "checkUpdates", label: "Check for updates", action: true, keywords: "version release install update and restart ce-wiki" },
    ],
  },
  {
    id: "appearance",
    title: "Appearance",
    fields: [
      { id: "theme", key: "theme", label: "App theme", app: true },
      { id: "color-mode", key: "colorMode", label: "Color mode", app: true, keywords: "light dark match system" },
      { id: "font-family", key: "fontFamily", label: "Font family", group: "This vault", options: [
        { id: "font-default", value: "default", label: "App default" },
        { id: "font-sans", value: "sans", label: "System sans" },
        { id: "font-serif", value: "serif", label: "Serif" },
        { id: "font-mono", value: "mono", label: "Monospace" },
      ] },
      { id: "sidebar-font-size", key: "sidebarFontSize", label: "Sidebar font size", min: 10, max: 18 },
      { id: "sidebar-row-height", key: "sidebarRowHeight", label: "Sidebar row height", min: 14, max: 40 },
      { id: "colored-folders", key: "coloredFolders", label: "Colored folders" },
      { id: "folder-background-colors", key: "folderBackgroundColors", label: "Folder background colors", keywords: "sidebar explorer tree gradient files" },
      { id: "folder-lines", key: "folderLines", label: "Folder lines", keywords: "sidebar explorer tree indent guides" },
      { id: "show-folder-counts", key: "showFolderCounts", label: "Show folder counts", keywords: "sidebar explorer tree markdown notes subfolders" },
      { id: "tab-font-size", key: "tabFontSize", label: "Tab font size", group: "Tabs", min: 10, max: 20, keywords: "tabs text" },
      { id: "tab-height", key: "tabHeight", label: "Tab height", min: 28, max: 60, keywords: "tabs" },
      { id: "tab-max-width", key: "tabMaxWidth", label: "Tab max width", min: 96, max: 400, step: 8, keywords: "tabs maximum" },
      { id: "live-max-width", key: "liveMaxWidth", label: "Live Preview max width", group: "Editor", editorWidth: true, keywords: "editor maximum readable line length" },
      { id: "preview-max-width", key: "previewMaxWidth", label: "Reading max width", editorWidth: true, keywords: "editor maximum readable line length" },
      { id: "source-max-width", key: "sourceMaxWidth", label: "Source max width", editorWidth: true, keywords: "editor maximum" },
      { id: "split-max-width", key: "splitMaxWidth", label: "Split max width", editorWidth: true, keywords: "editor maximum" },
    ],
  },
  {
    id: "modules",
    title: "Modules",
    fields: [{ id: "modules", key: "modules", label: "Activity rail", action: true, keywords: moduleKeywords }],
  },
  {
    id: "shortcuts",
    title: "Keyboard shortcuts",
    fields: [{ id: "shortcuts", key: "shortcuts", label: "Keyboard shortcuts", action: true }],
  },
  {
    id: "editor",
    title: "Editor",
    fields: [
      { id: "default-view", key: "defaultView", label: "Default view", group: "Notes", options: [
        { id: "view-live", value: "live", label: "Live Preview" },
        { id: "view-preview", value: "preview", label: "Reading" },
        { id: "view-source", value: "source", label: "Source" },
        { id: "view-split", value: "split", label: "Split" },
      ] },
      { id: "font-size", key: "fontSize", label: "Note font size", min: 10, max: 32 },
      { id: "frontmatter", key: "showFrontmatter", label: "Show frontmatter" },
      { id: "folds", key: "foldHeadings", label: "Fold headings" },
      { id: "properties", key: "showProperties", label: "Show properties" },
      { id: "exclude-file-references", key: "excludeFileReferences", label: "Exclude URLs and files from File info word counts" },
      { id: "editor-font-size", key: "editorFontSize", label: "Source font size", group: "Source", min: 8, max: 32 },
      { id: "tab-size", key: "tabSize", label: "Tab size", min: 1, max: 8 },
      { id: "word-wrap", key: "wordWrap", label: "Word wrap" },
      { id: "line-numbers", key: "showLineNumbers", label: "Line numbers" },
      { id: "minimap", key: "minimap", label: "Minimap" },
      { id: "insert-spaces", key: "insertSpaces", label: "Insert spaces" },
    ],
  },
  {
    id: "files",
    title: "Files",
    fields: [
      { id: "new-folder", key: "newNoteFolder", label: "New note folder", folder: true },
      { id: "attachment-folder", key: "attachmentFolder", label: "Folder for pasted images and dropped attachments", folder: true },
      { id: "templates-folder", key: "templatesFolder", label: "Templates folder", folder: true },
      { id: "hidden-file-globs", key: "hiddenFileGlobs", label: "Hidden file globs", globs: true },
      { id: "aliases", key: "showAliases", label: "Show aliases in titles" },
    ],
  },
  {
    id: "links",
    title: "Links",
    fields: [
      { id: "backlinks", key: "showBacklinks", label: "Show backlinks pane" },
      { id: "missing", key: "createMissingNotes", label: "Create notes from unresolved links" },
      { id: "new-pane", key: "openLinksInNewPane", label: "Open note links in a new pane" },
      { id: "external-links", key: "externalLinkTarget", label: "Open external links", options: [
        { id: "external-default", value: "default", label: "Default browser" },
        { id: "external-modal", value: "modal", label: "Open in modal" },
      ] },
      { id: "unresolved", key: "showUnresolvedLinks", label: "Show unresolved links" },
      { id: "hover", key: "hoverPreview", label: "Hover preview" },
      { id: "external-link-style", key: "externalLinkStyle", label: "External link style", group: "Link appearance", options: linkOptions("external-style", linkStyles) },
      { id: "external-link-icon", key: "externalLinkIcon", label: "External link icon", options: linkOptions("external-icon", linkIcons) },
      { id: "internal-link-style", key: "internalLinkStyle", label: "Internal link style", options: linkOptions("internal-style", linkStyles) },
      { id: "internal-link-icon", key: "internalLinkIcon", label: "Internal link icon", options: linkOptions("internal-icon", linkIcons) },
    ],
  },
  {
    id: "autosave",
    title: "Saving & trash",
    fields: [
      { id: "autosave-mode", key: "autoSave", label: "Auto save", options: [
        { id: "autosave-off", value: "off", label: "Off" },
        { id: "autosave-after-delay", value: "afterDelay", label: "After a delay" },
        { id: "autosave-focus", value: "onFocusChange", label: "When the note loses focus" },
      ] },
      { id: "autosave-delay", key: "autoSaveDelay", label: "Delay (ms)", min: 200, max: 60000, step: 100 },
      { id: "trash", key: "useTrash", label: "Move deleted notes to trash" },
      { id: "trash-folder", key: "trashFolder", label: "Trash folder", folder: true },
    ],
  },
  {
    id: "recovery",
    title: "Recovery",
    fields: [
      { id: "recovery-enabled", key: "recoveryEnabled", label: "Keep snapshots on save" },
      { id: "recovery-limit", key: "recoveryLimit", label: "Snapshots per note", min: 1, max: 100 },
    ],
  },
] as const;

export type SettingsSection = typeof wikiSettingsSections[number];
export type WikiSetting = SettingsSection["fields"][number];

export function visibleWikiSettings(active: SettingsSection["id"], query: string, themeNames = "", shortcutMatch = false, moduleMatch = false) {
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return wikiSettingsSections.filter(section => section.id === active);

  return wikiSettingsSections.map(section => ({
    ...section,
    fields: section.fields.filter(field => {
      if (field.key === "shortcuts" && shortcutMatch) return true;
      if (field.key === "modules" && moduleMatch) return true;
      const options = "options" in field ? field.options.map(option => option.label).join(" ") : "";
      const text = [section.title, field.label, field.key, options, field.key === "theme" ? themeNames : "", "keywords" in field ? field.keywords : ""].join(" ").toLowerCase();
      return tokens.every(token => text.includes(token));
    }),
  })).filter(section => section.fields.length > 0);
}
