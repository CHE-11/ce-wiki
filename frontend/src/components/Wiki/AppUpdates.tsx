import { getVersion } from "@tauri-apps/api/app";
import { ExternalLink, Loader2, RefreshCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { browserOpenExternal } from "@/lib/browser-client";
import { checkAppUpdate } from "@/lib/git-client";
import { messageOf } from "@/lib/tree";

type UpdateState = {
  checking: boolean;
  lastCheck?: { at: Date; available?: string | null; error?: string };
};

// Keep a pending check and its result when searching or reopening Settings.
const useUpdates = create<UpdateState>(() => ({ checking: false }));

async function checkForUpdates() {
  if (useUpdates.getState().checking) return;
  useUpdates.setState({ checking: true });
  try {
    const available = await checkAppUpdate();
    useUpdates.setState({ lastCheck: { at: new Date(), available } });
  } catch (error) {
    useUpdates.setState({ lastCheck: { at: new Date(), error: messageOf(error) || "Try again later." } });
  } finally {
    useUpdates.setState({ checking: false });
  }
}

export function AppUpdates({ label }: { label: string }) {
  const { checking, lastCheck } = useUpdates();
  const [version, setVersion] = useState("…");
  const [openError, setOpenError] = useState("");

  useEffect(() => {
    void getVersion().then(value => setVersion("v" + value.replace(/^v/i, "")), () => setVersion("Unavailable"));
  }, []);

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
      </div>
      <button id="wiki-settings-check-updates" type="button" disabled={checking} aria-busy={checking}
        onClick={() => { setOpenError(""); return checkForUpdates(); }}
        className="inline-flex h-8 min-w-40 items-center justify-center gap-2 rounded-md border border-zinc-700 px-3 text-xs font-medium text-zinc-300 enabled:hover:bg-zinc-800 enabled:hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-wait">
        {checking ? <Loader2 id="wiki-settings-check-spinner" size={14} className="motion-safe:animate-spin" aria-hidden="true" />
          : <RefreshCcw id="wiki-settings-check-icon" size={14} aria-hidden="true" />}
        {checking ? "Checking…" : label}
      </button>
    </div>
  );
}
