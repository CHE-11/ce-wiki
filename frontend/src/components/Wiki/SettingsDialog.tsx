import { Blocks, Code2, Folder, FolderOpen, FolderPlus, Keyboard, Link2, Monitor, Moon, Palette, RotateCcw, Save, Search, Sun, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { COLOR_MODE_OPTIONS, THEMES, publishAppearance, readAppearance, resolveMode } from "@/lib/appearance";
import { patchAppSettings } from "@/lib/git-client";
import { folderBackgroundStyle, folderPathColor, treeIndentStyle } from "@/lib/tree-style";
import { scaleByZoom, scaledPx, useZoomLevel } from "@/lib/zoom";
import { cn } from "@/lib/cn";
import { sameProject } from "@/lib/paths";
import { vaultName } from "@/lib/recent-vaults";
import { DEFAULT_VAULT_SETTINGS, type VaultSettings } from "@/lib/wiki-vault";
import { Dialog } from "../Dialogs/Dialog";
import { NumberInput } from "../NumberInput";
import { SettingsSwitch } from "../Settings/SettingsSwitch";
import { VaultFolderCombobox } from "../Settings/VaultFolderCombobox";
import { AppUpdates } from "./AppUpdates";
import { ModuleSettings, matchingModules, type ModuleSettingsProps } from "./ModuleSettings";
import { LinkPreview } from "./NoteLink";
import { ShortcutSettings, matchingShortcuts } from "./ShortcutSettings";
import { wikiFonts, wikiSettingsSections, wikiSidebarMetrics, visibleWikiSettings, type WikiSetting, type SettingsSection } from "./settings";

const icons = { vault: FolderOpen, app: Monitor, appearance: Palette, modules: Blocks, shortcuts: Keyboard, editor: Code2, files: Folder, links: Link2, autosave: Save, recovery: RotateCcw };
const fieldClass = "h-8 min-w-0 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-100 outline-none focus:border-sky-500 disabled:opacity-50";
const buttonClass = "rounded px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-500";

type Props = ModuleSettingsProps & {
  open: boolean;
  vaultPath: string;
  recentVaults: string[];
  settings: VaultSettings;
  onChange: (settings: VaultSettings) => void;
  onOpenVault: (recentPath?: string) => void;
  prepareUpdate: () => Promise<void>;
  onClose: () => void;
};

const modeIcons = { dark: Moon, light: Sun, system: Monitor };
const themeNames = THEMES.map(theme => theme.label).join(" ");
type Appearance = ReturnType<typeof readAppearance>;

function subscribePalette(onChange: () => void) {
  window.addEventListener("ce-wiki-palette-change", onChange);
  return () => window.removeEventListener("ce-wiki-palette-change", onChange);
}

function ThemePicker({ id, appearance, onSelect }: {
  id: string;
  appearance: Appearance;
  onSelect: (theme: Appearance["theme"]) => void;
}) {
  const getMode = () => resolveMode(appearance.colorMode);
  const mode = useSyncExternalStore(subscribePalette, getMode, getMode);
  return (
    <div id={id + "-picker"} role="group" aria-labelledby={id + "-label"}
      className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.75rem),1fr))] gap-2">
      {THEMES.map(theme => {
        const optionId = id + "-" + theme.id;
        const selected = appearance.theme === theme.id;
        const swatch = theme.swatch[mode];
        return (
          <button id={optionId} key={theme.id} type="button" aria-pressed={selected}
            onClick={() => onSelect(theme.id)}
            className={cn(
              "flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm tracking-tight focus-visible:outline-2 focus-visible:outline-sky-500",
              selected ? "border-sky-500 bg-zinc-800 text-zinc-100" : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800",
            )}>
            <span id={optionId + "-swatch"} aria-hidden="true" style={{ background: swatch.background }}
              className="relative h-7 w-10 shrink-0 overflow-hidden rounded border border-zinc-600">
              <span id={optionId + "-swatch-surface"} style={{ background: swatch.surface }}
                className="absolute right-1 bottom-1 h-2.5 w-4 rounded-sm" />
              <span id={optionId + "-swatch-accent"} style={{ background: swatch.accent }}
                className="absolute top-1 left-1 size-1.5 rounded-full" />
              <span id={optionId + "-swatch-text"} style={{ color: swatch.text }}
                className="absolute top-0.5 right-1 text-[8px] leading-none font-semibold">A</span>
            </span>
            <span id={optionId + "-label"}>{theme.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function AppSettingRow({ field, appearance, onChange }: {
  field: Extract<WikiSetting, { app: true }>;
  appearance: Appearance;
  onChange: (patch: Partial<Appearance>) => void;
}) {
  const id = "wiki-settings-" + field.id;
  return (
    <div id={id} className={cn("flex min-h-11 gap-2 py-2",
      field.key === "theme" ? "flex-col" : "items-center justify-between max-sm:flex-col max-sm:items-stretch")}>
      <span id={id + "-label"} className="text-sm text-zinc-200">{field.label}</span>
      {field.key === "theme" ? (
        <ThemePicker id={id} appearance={appearance} onSelect={theme => onChange({ theme })} />
      ) : (
        <div id={id + "-options"} role="radiogroup" aria-labelledby={id + "-label"} className="flex rounded-md border border-zinc-700 bg-zinc-950 p-0.5 sm:w-60">
          {COLOR_MODE_OPTIONS.map(mode => {
            const Icon = modeIcons[mode.id];
            return (
              <label id={id + "-" + mode.id} key={mode.id} title={mode.label}
                className={cn("relative flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded text-xs has-focus-visible:outline-2 has-focus-visible:outline-sky-500",
                  appearance.colorMode === mode.id ? "bg-zinc-800 font-medium text-zinc-100" : "text-zinc-400 hover:text-zinc-100")}>
                <input id={id + "-" + mode.id + "-input"} className="sr-only" type="radio" name={id} value={mode.id}
                  checked={appearance.colorMode === mode.id} onChange={() => onChange({ colorMode: mode.id })} />
                <Icon id={id + "-" + mode.id + "-icon"} size={13} aria-hidden="true" />
                {mode.id === "system" ? "System" : mode.label}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AppearancePreview({ settings }: Pick<Props, "settings">) {
  const id = "wiki-settings-preview";
  const zoom = useZoomLevel();
  const sidebar = wikiSidebarMetrics(settings);
  const iconSize = scaleByZoom(sidebar.iconSize, zoom);
  return (
    <div id={id} aria-hidden="true" style={{ fontFamily: wikiFonts[settings.fontFamily] }}
      className="mt-3 flex items-stretch overflow-hidden rounded-md border border-zinc-800 bg-zinc-950">
      <div id={id + "-files"} className="flex min-w-0 flex-1 flex-col justify-center border-r border-zinc-800 bg-chrome px-3 py-2 text-zinc-300"
        style={{ fontSize: scaledPx(settings.sidebarFontSize, zoom) }}>
        {["Projects", "Journal"].map((name, depth) => (
          <div id={id + "-" + name} key={name} className={cn("flex items-center gap-1 leading-[1.2]", settings.folderBackgroundColors && "tree-folder-bg")}
            style={{
              ...treeIndentStyle(depth, { iconSize, folderLines: settings.folderLines }, "0px"),
              ...settings.folderBackgroundColors && folderBackgroundStyle(0),
              height: scaledPx(sidebar.rowHeight, zoom),
              color: settings.coloredFolders ? folderPathColor(name) : undefined,
            }}>
            <Folder id={id + "-" + name + "-icon"} size={iconSize} className={cn("shrink-0", !settings.coloredFolders && "text-sky-300/80")} />
            <span id={id + "-" + name + "-name"} className="truncate">{name}</span>
            {settings.showFolderCounts && (
              <span id={id + "-" + name + "-count"} className="ml-auto shrink-0 text-[0.8em] text-zinc-400 tabular-nums">{depth === 0 ? 12 : 3}</span>
            )}
          </div>
        ))}
      </div>
      <div id={id + "-pane"} className="flex min-w-0 flex-[1.5] flex-col">
        <div id={id + "-tabs"} className="flex items-center border-b border-zinc-800 px-1" style={{ height: `${settings.tabHeight / 16}rem` }}>
          <div id={id + "-tab"} className="flex min-w-0 items-center gap-1 rounded bg-zinc-800 pr-1 pl-2 leading-tight text-zinc-100"
            style={{ fontSize: `${settings.tabFontSize / 16}rem`, maxWidth: `${settings.tabMaxWidth / 16}rem`, height: `${Math.max(24, settings.tabHeight - 12) / 16}rem` }}>
            <span id={id + "-tab-title"} className="truncate">Weekend field notes.md</span>
            <X id={id + "-tab-close"} size={12} className="mx-1 shrink-0 text-zinc-400" />
          </div>
        </div>
        <div id={id + "-note"} className="flex flex-1 flex-col justify-center px-3 py-2" style={{ fontSize: scaledPx(settings.fontSize, zoom) }}>
          <strong id={id + "-title"} className="truncate font-semibold text-zinc-100">Field notes</strong>
          <span id={id + "-body"} className="truncate text-zinc-400">The trail follows the river.</span>
        </div>
      </div>
    </div>
  );
}

function SettingRow({ field, settings, vaultPath, onChange }: Pick<Props, "settings" | "vaultPath" | "onChange"> & { field: Exclude<WikiSetting, { app: true } | { action: true }> }) {
  const id = "wiki-settings-" + field.id;
  const wide = "folder" in field || "options" in field || "globs" in field;
  const inputId = wide ? id + "-input" : id;
  const rowHeight = field.key === "sidebarRowHeight" ? wikiSidebarMetrics(settings).rowHeight : undefined;
  const update = (value: VaultSettings[typeof field.key]) => onChange({ ...settings, [field.key]: value });

  return (
    <div
      id={wide ? id : id + "-field"}
      className={cn("flex min-h-11 items-center justify-between gap-3 py-2", wide && "max-sm:flex-col max-sm:items-stretch max-sm:gap-1")}
    >
      <label id={id + "-label"} htmlFor={inputId} className="cursor-pointer text-sm text-zinc-200">{field.label}
        {("editorWidth" in field || ("min" in field && field.key !== "tabSize" && field.key !== "autoSaveDelay" && field.key !== "recoveryLimit")) &&
          <span id={id + "-unit"} className="ml-1 text-xs text-zinc-400">(px)</span>}
        {field.key === "fontSize" && <span id={id + "-hint"} className="block text-xs text-zinc-400">Live Preview and Reading</span>}
        {field.key === "showFolderCounts" && <span id={id + "-hint"} className="block text-xs text-zinc-400">Count visible Markdown notes, including those in subfolders.</span>}
        {field.key === "splitMaxWidth" && <span id={id + "-hint"} className="block text-xs text-zinc-400">Both panes combined</span>}
        {rowHeight !== undefined && rowHeight > settings.sidebarRowHeight && (
          <span id={id + "-hint"} className="block text-xs text-zinc-400">
            Using {rowHeight} px to fit the current font.
          </span>
        )}
      </label>
      {"options" in field ? (
        <select id={inputId} value={settings[field.key]} className={cn(fieldClass, "sm:w-60")} onChange={event => update(event.target.value)}>
          {field.options.map(option => (
            <option id={"wiki-settings-" + option.id} key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      ) : "globs" in field ? (
        <div id={id + "-editor"} className="min-w-0 sm:w-60">
          <textarea
            id={inputId}
            aria-describedby={id + "-hint"}
            rows={3}
            value={settings[field.key]}
            onChange={event => update(event.target.value)}
            spellCheck={false}
            className={cn(fieldClass, "block h-auto min-h-16 w-full resize-y py-1.5 font-mono text-xs")}
          />
          <p id={id + "-hint"} className="mt-1 text-xs text-zinc-400">
            One glob per line. Use *.tmp for file names or drafts/** for a folder. Toggle visibility in the explorer.
          </p>
        </div>
      ) : field.key === "attachmentFolder" || field.key === "templatesFolder" ? (
        <div id={id + "-editor"} className="min-w-0 sm:w-60 sm:shrink-0">
          <VaultFolderCombobox
            key={vaultPath}
            id={inputId}
            vaultPath={vaultPath}
            value={settings[field.key]}
            attachments={field.key === "attachmentFolder"}
            describedBy={id + "-hint"}
            className={fieldClass}
            onChange={update}
          />
          <p id={id + "-hint"} className="mt-1 text-xs text-zinc-400">
            {field.key === "attachmentFolder" ? "Relative to this vault. Created on first paste." : "Includes templates in subfolders."}
          </p>
        </div>
      ) : "folder" in field ? (
        <input id={inputId} value={settings[field.key]} spellCheck={false} className={cn(fieldClass, "sm:w-60")} onChange={event => update(event.target.value)} />
      ) : "editorWidth" in field ? (
        <input
          id={inputId}
          inputMode="numeric"
          placeholder="Full width"
          title="Leave blank for full width"
          value={settings[field.key] ?? ""}
          className={cn(fieldClass, "w-24 text-right tabular-nums placeholder:text-zinc-400")}
          onChange={event => {
            const text = event.target.value.trim();
            if (!text) update(null);
            else if (/^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text))) update(Number(text));
          }}
        />
      ) : "min" in field ? (
        <NumberInput
          id={inputId}
          value={settings[field.key]}
          min={field.min}
          max={field.max}
          step={"step" in field ? field.step : 1}
          disabled={(field.key === "autoSaveDelay" && settings.autoSave !== "afterDelay") || (field.key === "recoveryLimit" && !settings.recoveryEnabled)}
          onChange={update}
          className={cn(fieldClass, "w-24 text-right tabular-nums")}
        />
      ) : (
        <SettingsSwitch id={inputId} checked={settings[field.key]} onChange={event => update(event.target.checked)} />
      )}
    </div>
  );
}

function VaultList({ label, vaultPath, recentVaults, onOpenVault }: Pick<Props, "vaultPath" | "recentVaults" | "onOpenVault"> & { label: string }) {
  return (
    <div className="pt-2">
      <button id="wiki-open-vault" type="button" onClick={() => onOpenVault()}
        className={cn(buttonClass, "inline-flex h-8 items-center gap-2 rounded-md border border-zinc-700 px-3 font-medium")}>
        <FolderPlus id="wiki-open-vault-icon" size={14} aria-hidden="true" />
        <span id="wiki-open-vault-label">{label}</span>
      </button>
      <h4 id="wiki-settings-recent-heading" className="mt-5 mb-2 text-xs font-medium text-zinc-400">Recent vaults</h4>
      <ul aria-labelledby="wiki-settings-recent-heading" className="space-y-1">
        <li id="wiki-settings-current-vault" aria-current="true"
          className="flex flex-wrap items-center gap-2 rounded-md bg-sky-500/10 px-3 py-2 ring-1 ring-inset ring-sky-500/30">
          <div id="wiki-settings-vault-details" className="min-w-0 flex-[1_1_12rem] select-text">
            <p id="wiki-settings-vault-name" className="text-sm font-medium wrap-anywhere text-zinc-100">{vaultName(vaultPath)}</p>
            <p id="wiki-settings-vault-path" className="mt-1 text-xs wrap-anywhere text-zinc-400">{vaultPath}</p>
          </div>
          <span className="rounded bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-300">Current</span>
        </li>
        {recentVaults.filter(path => !sameProject(path, vaultPath)).map((path, index) => (
          <li key={path}>
            <button id={"wiki-settings-recent-vault-" + index} type="button" onClick={() => onOpenVault(path)}
              className={cn(buttonClass, "block w-full rounded-md px-3 py-2 text-left wrap-anywhere")}>
              <span className="block text-sm font-medium">{vaultName(path)}</span>
              <span className="mt-1 block text-xs text-zinc-400">{path}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SettingsForm({ vaultPath, recentVaults, settings, onChange, onOpenVault, prepareUpdate, ...railProps }: Omit<Props, "open" | "onClose">) {
  const [active, setActive] = useState<SettingsSection["id"]>(wikiSettingsSections[0].id);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const shortcuts = active === "shortcuts" || query.trim() ? matchingShortcuts(query, settings.shortcuts) : [];
  const modules = active === "modules" || query.trim() ? matchingModules(query, railProps.rails.dataviewPanels) : [];
  const sections = visibleWikiSettings(active, query, themeNames, shortcuts.length > 0, modules.length > 0);
  const [appearance, setAppearance] = useState(readAppearance);
  const [appearanceError, setAppearanceError] = useState("");
  const [saving, setSaving] = useState(false);

  async function changeAppearance(patch: Partial<Appearance>) {
    if (saving) return;
    const next = { ...appearance, ...patch };
    setSaving(true);
    setAppearanceError("");
    setAppearance(publishAppearance(next.theme, next.colorMode));
    try {
      await patchAppSettings(patch);
    } catch (error) {
      setAppearance(publishAppearance(appearance.theme, appearance.colorMode));
      setAppearanceError("Couldn’t save app appearance. Try again. " + String(error));
    } finally {
      setSaving(false);
    }
  }

  const searching = !!query.trim();

  useEffect(() => {
    const previous = document.activeElement;
    search.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [active, query]);

  function clearSearch() {
    setQuery("");
    search.current?.focus();
  }

  return (
    <div id="wiki-settings-form" data-find-owner="" className="flex h-full flex-col">
      <div id="wiki-settings-toolbar" className="shrink-0 border-b border-zinc-800 bg-zinc-950/40 px-3 py-2">
        <div id="wiki-settings-search-field" className="relative">
          <Search id="wiki-settings-search-icon" size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-zinc-500" />
          <input
            id="wiki-settings-search"
            ref={search}
            data-find-input=""
            aria-label="Search settings"
            placeholder="Search settings…"
            spellCheck={false}
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key !== "Escape" || !query || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              clearSearch();
            }}
            className={cn(fieldClass, "w-full pr-16 pl-8 placeholder:text-zinc-500")}
          />
          {query ? (
            <button
              id="wiki-settings-search-clear"
              type="button"
              title="Clear search"
              aria-label="Clear search"
              onClick={clearSearch}
              className={cn(buttonClass, "absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center p-0")}
            >
              <X id="wiki-settings-search-clear-icon" size={14} />
            </button>
          ) : (
            <kbd id="wiki-settings-search-shortcut" className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline">Ctrl+F</kbd>
          )}
        </div>
      </div>

      <div id="wiki-settings-content" className="flex min-h-0 flex-1">
        <nav id="wiki-settings-nav" aria-label="Settings" className="flex w-12 shrink-0 flex-col gap-1 overflow-y-auto border-r border-zinc-800 bg-zinc-950/60 p-2 sm:w-52">
          {wikiSettingsSections.map(({ id, title }) => {
            const Icon = icons[id];
            const selected = !searching && active === id;
            return (
              <button
                id={"wiki-settings-tab-" + id}
                key={id}
                type="button"
                title={title}
                aria-label={title}
                aria-current={selected ? "page" : undefined}
                onClick={() => {
                  setActive(id);
                  setQuery("");
                }}
                className={cn(
                  "flex min-h-8 shrink-0 items-center gap-2 rounded-md px-2 py-1 text-left text-xs focus-visible:outline-2 focus-visible:outline-sky-500",
                  selected ? "bg-sky-500/15 font-medium text-zinc-100 ring-1 ring-sky-500/30" : "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100",
                )}
              >
                <Icon id={"wiki-settings-icon-" + id} size={14} className={cn("shrink-0", selected ? "text-sky-400" : "text-zinc-500")} />
                <span id={"wiki-settings-tab-label-" + id} className="hidden sm:inline">{title}</span>
              </button>
            );
          })}
        </nav>

        <div id="wiki-settings-results" ref={results} className="min-w-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
          {sections.map(section => {
            const id = "wiki-settings-" + section.id;
            return (
              <section id={id} key={id} aria-labelledby={id + "-heading"}>
                <h3 id={id + "-heading"} className="mb-1 text-base font-medium text-zinc-100">{section.title}</h3>
                {section.id === "recovery" && (
                  <p id={id + "-scope"} className="mb-2 text-xs leading-5 text-zinc-400">
                    Each save keeps the previous version in this vault. Open a note and choose Recovery to preview or restore a snapshot. Turning this off keeps existing snapshots.
                  </p>
                )}
                {section.fields.some(field => "app" in field) && (
                  <p id={id + "-scope"} className="mb-1 text-xs text-zinc-400">Theme and color mode apply across ce-wiki.</p>
                )}
                <div id={id + "-body"} className="divide-y divide-zinc-800">
                  {section.fields.map(field => field.key === "shortcuts" ? (
                    <ShortcutSettings key={field.key} items={shortcuts} value={settings.shortcuts}
                      onChange={shortcuts => onChange({ ...settings, shortcuts })} />
                  ) : field.key === "modules" ? (
                    <ModuleSettings key={field.key} {...railProps} items={modules}
                      onShowAll={() => { setActive("modules"); setQuery(""); }} />
                  ) : field.key === "checkUpdates" ? (
                    <AppUpdates key={field.key} label={field.label} prepareUpdate={prepareUpdate} autoCheck={!searching} />
                  ) : "action" in field ? (
                    <VaultList key={field.key} label={field.label} vaultPath={vaultPath}
                      recentVaults={recentVaults} onOpenVault={onOpenVault} />
                  ) : "app" in field ? (
                    <AppSettingRow key={field.key} field={field} appearance={appearance} onChange={changeAppearance} />
                  ) : (
                    <div id={id + "-row-" + field.id} key={field.key}>
                      {!searching && "group" in field && (
                        <h4 id={id + "-group-" + field.id} className="pt-3 pb-1 text-xs font-medium text-zinc-400">{field.group}</h4>
                      )}
                      <SettingRow field={field} settings={settings} vaultPath={vaultPath} onChange={onChange} />
                    </div>
                  ))}
                </div>
                {section.id === "appearance" && !searching && <AppearancePreview settings={settings} />}
                {section.id === "links" && !searching && <LinkPreview settings={settings} />}
              </section>
            );
          })}
          {!sections.length && (
            <div id="wiki-settings-empty" className="flex h-full flex-col items-center justify-center gap-2">
              <p id="wiki-settings-no-matches" role="status" className="text-sm text-zinc-400">No matching settings</p>
              <button id="wiki-settings-clear-filter" type="button" onClick={clearSearch} className={buttonClass}>Clear search</button>
            </div>
          )}
        </div>
      </div>

      {appearanceError && <p id="wiki-settings-error" role="alert" className="px-4 py-2 text-xs wrap-anywhere text-red-400">{appearanceError}</p>}
      <div id="wiki-settings-footer" className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-zinc-800 px-3 py-2">
        {sections.length === 1 && sections[0].id === "app" ? (
          <p id="wiki-settings-app-scope" className="text-[11px] text-zinc-400">Updates apply to ce-wiki across all vaults.</p>
        ) : sections.length === 1 && sections[0].id === "modules" ? (
          <p id="wiki-modules-path" className="text-[11px] wrap-anywhere text-zinc-400">Module layout saves to .ce-ade-vault/workspace.json</p>
        ) : (
          <>
            <button id="wiki-settings-reset" type="button" className={buttonClass} onClick={() => onChange({ ...DEFAULT_VAULT_SETTINGS })}>
              Restore vault defaults
            </button>
            <p id="wiki-settings-path" className="text-[11px] wrap-anywhere text-zinc-400">Vault settings save to .ce-ade-vault/settings.json</p>
          </>
        )}
      </div>
    </div>
  );
}

export function SettingsDialog({ open, onClose, ...formProps }: Props) {
  return (
    <Dialog
      id="wiki-settings-dialog"
      title="Settings"
      open={open}
      onClose={onClose}
      panelClassName="h-[42rem] max-w-3xl"
      bodyClassName="overflow-hidden p-0"
      headerActions={(
        <button id="wiki-settings-close" type="button" className={buttonClass} onClick={onClose}>Close</button>
      )}
    >
      <SettingsForm {...formProps} />
    </Dialog>
  );
}
