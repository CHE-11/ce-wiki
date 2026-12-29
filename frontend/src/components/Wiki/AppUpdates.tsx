import { getVersion } from "@tauri-apps/api/app";
import { Download, ExternalLink, Loader2, RefreshCcw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { browserOpenExternal } from "@/lib/browser-client";
import { appUpdatesEnabled, checkAppUpdate, installAppUpdate } from "@/lib/git-client";
import { messageOf } from "@/lib/tree";

type UpdateState = {
  checking: boolean;
  progress?: number;
  installError?: string;
  lastCheck?: { at: Date; available?: string | null; error?: string };
};

// Keep a pending check and its result when searching or reopening Settings.
const useUpdates = create<UpdateState>(() => ({ checking: false }));

async function checkForUpdates() {
  const { checking, progress } = useUpdates.getState();
  if (checking || progress !== undefined) return;
  useUpdates.setState({ checking: true, installError: undefined });
  try {
    const available = await checkAppUpdate();
    useUpdates.setState({ lastCheck: { at: new Date(), available } });
  } catch (error) {
    useUpdates.setState({ lastCheck: { at: new Date(), error: messageOf(error) || "Try again later." } });
  } finally {
    useUpdates.setState({ checking: false });
  }
}

async function installUpdate(prepareUpdate: () => Promise<void>) {
  const { checking, lastCheck, progress } = useUpdates.getState();
  if (checking || progress !== undefined || !lastCheck?.available) return;
  useUpdates.setState({ progress: 0, installError: undefined });
  try {
    await prepareUpdate();
    await installAppUpdate(lastCheck.available, percent => useUpdates.setState({ progress: percent }));
  } catch (error) {
    useUpdates.setState({ progress: undefined, installError: messageOf(error) || "Update failed. Try again." });
  }
}

function UpdateProgress({ percent }: { percent: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Prevent new edits between the workspace check and the installer's automatic exit.
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  return (
    <dialog id="wiki-update-progress" ref={dialog} aria-label="Updating ce-wiki"
      onCancel={event => event.preventDefault()}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}
      className="m-auto rounded-lg border border-zinc-700 bg-zinc-900 p-5 text-sm text-zinc-100 backdrop:bg-black/60">
      <p role="status" className="flex items-center gap-2">
        <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden="true" />
        {percent === 100 ? "Installing update…" : percent ? `Downloading update… ${percent}%` : "Preparing update…"}
      </p>
      <p className="mt-2 text-xs text-zinc-400">ce-wiki will restart automatically.</p>
    </dialog>
  );
}

export function AppUpdates({ label, autoCheck, prepareUpdate }: {
  label: string;
  autoCheck: boolean;
  prepareUpdate: () => Promise<void>;
}) {
  const { checking, lastCheck, progress, installError } = useUpdates();
  const installing = progress !== undefined;
  const [version, setVersion] = useState("…");
  const [openError, setOpenError] = useState("");

  useEffect(() => {
    void getVersion().then(value => setVersion("v" + value.replace(/^v/i, "")), () => setVersion("Unavailable"));
  }, []);

  useEffect(() => {
    if (autoCheck && appUpdatesEnabled && !useUpdates.getState().lastCheck?.available) void checkForUpdates();
  }, [autoCheck]);

  return (
    <div id="wiki-settings-updates" className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div id="wiki-settings-version-block" className="min-w-0 flex-[1_1_14rem]">
        <p id="wiki-settings-version-label" className="text-xs font-medium text-zinc-400">App version</p>
        <p id="wiki-settings-version" className="mt-1 font-mono text-sm text-zinc-200 select-text">{version}</p>
        <p id="wiki-settings-update-status" role="status" className="mt-1 text-xs leading-5 wrap-anywhere text-zinc-400 empty:hidden">
          {checking ? "Checking for updates…" : lastCheck && (
            <>
              Last checked {lastCheck.at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} ·{" "}
              {lastCheck.error ? (
                <span id="wiki-settings-update-failed" className="text-amber-300">Check failed. {lastCheck.error}</span>
              ) : lastCheck.available ? (
                <span id="wiki-settings-update-available" className="text-sky-400">Update available (v{lastCheck.available.replace(/^v/i, "")})</span>
              ) : (
                <span id="wiki-settings-up-to-date" className="text-emerald-300">Up to date</span>
              )}
            </>
          )}
        </p>
        {!checking && lastCheck?.available && (
          <button id="wiki-settings-view-release" type="button"
            onClick={() => {
              setOpenError("");
              void browserOpenExternal("https://github.com/CHE-11/ce-wiki/releases/latest").catch(error => setOpenError(messageOf(error)));
            }}
            className="mt-1 inline-flex items-center gap-1 rounded text-xs text-sky-400 hover:underline focus-visible:outline-2 focus-visible:outline-sky-500">
            View release <ExternalLink id="wiki-settings-release-icon" size={12} aria-hidden="true" />
          </button>
        )}
        {openError && <p id="wiki-settings-release-error" role="alert" className="text-xs wrap-anywhere text-red-400">{openError}</p>}
        {installError && <p id="wiki-settings-install-error" role="alert" className="mt-1 text-xs wrap-anywhere text-amber-300">{installError}</p>}
      </div>
      <div className="flex flex-col gap-1">
        {!checking && lastCheck?.available && (
          <button id="wiki-settings-install-update" type="button" disabled={installing}
            onClick={() => { setOpenError(""); return installUpdate(prepareUpdate); }}
            className="inline-flex h-8 items-center justify-center gap-2 rounded-md bg-sky-400 px-3 text-xs font-medium text-zinc-950 enabled:hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500">
            <Download size={14} aria-hidden="true" /> Update and restart
          </button>
        )}
        <button id="wiki-settings-check-updates" type="button" disabled={checking || installing} aria-busy={checking}
          onClick={() => { setOpenError(""); return checkForUpdates(); }}
          className="inline-flex h-8 min-w-40 items-center justify-center gap-2 rounded-md border border-zinc-700 px-3 text-xs font-medium text-zinc-300 enabled:hover:bg-zinc-800 enabled:hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-wait">
          {checking ? <Loader2 id="wiki-settings-check-spinner" size={14} className="motion-safe:animate-spin" aria-hidden="true" />
            : <RefreshCcw id="wiki-settings-check-icon" size={14} aria-hidden="true" />}
          {checking ? "Checking…" : label}
        </button>
      </div>
      {installing && <UpdateProgress percent={progress} />}
    </div>
  );
}
