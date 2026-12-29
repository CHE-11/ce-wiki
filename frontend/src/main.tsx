import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { WindowBar } from "./components/WindowBar";
import type { PaletteMode } from "./components/Wiki/CommandPalette";
import { applyAppearance, applyUserThemeCss, publishAppearance, readAppearance } from "./lib/appearance";
import { takeCliOpen, themeCss } from "./lib/git-client";
import { vaultName } from "./lib/recent-vaults";
import { sameProject } from "./lib/paths";
import { useSettings } from "./lib/stores/settings";
import { loadWorkspaceState, flushWorkspaceState } from "./lib/workspace-state";
import { applyZoom, readBaseFont, readZoom } from "./lib/zoom";
import { devFeedbackEnabled, installDevFeedback } from "./lib/dev-feedback-client";
import "./index.css";

const WikiWorkspace = lazy(async () => ({ default: (await import("./components/Wiki/WikiWorkspace")).WikiWorkspace }));
const label = isTauri() ? getCurrentWebview().label : "";
const desktop = label === "main" || label.startsWith("wiki-");

if (devFeedbackEnabled && desktop) installDevFeedback();

type Launch = Awaited<ReturnType<typeof takeCliOpen>>[number];

function launchRoot(launch?: Launch) {
  return launch?.folders[0] ?? launch?.files[0]?.replace(/[^\\/]+$/, "");
}

function Wiki({ initial }: { initial?: Launch }) {
  const [root, setRoot] = useState(launchRoot(initial));
  const [files, setFiles] = useState(initial?.files ?? []);
  const [nonce, setNonce] = useState(1);
  const [palette, setPalette] = useState<PaletteMode | null>(null);
  const [error, setError] = useState(initial?.errors.join("\n"));
  const confirmChange = useRef<() => Promise<boolean>>(null);
  const current = useRef(root);
  current.current = root;

  useEffect(() => {
    document.title = root ? vaultName(root) + " - ce-wiki" : "ce-wiki";
    if (desktop) void getCurrentWindow().setTitle(document.title);
  }, [root]);

  useEffect(() => {
    if (!desktop) return;
    const host = getCurrentWindow();
    let closing = false;
    const close = host.onCloseRequested(async event => {
      event.preventDefault();
      if (closing) return;
      closing = true;
      try {
        if (await confirmChange.current?.() === false) return;
        await flushWorkspaceState();
        await host.destroy();
      } catch (reason) {
        setError(String(reason));
      } finally {
        closing = false;
      }
    });
    async function receive() {
      for (const launch of await takeCliOpen()) {
        if (launch.errors.length) setError(launch.errors.join("\n"));
        const folder = launchRoot(launch);
        if (!folder) continue;
        if (!current.current || !sameProject(current.current, folder)) {
          if (await confirmChange.current?.() === false) continue;
          current.current = folder;
          setRoot(folder);
          setPalette(null);
        }
        setFiles(launch.files);
        setNonce(value => value + 1);
      }
    }
    const drain = () => void receive().catch(reason => setError(String(reason)));
    const open = listen("cli-open", drain);
    void open.then(drain);
    return () => { void close.then(stop => stop()); void open.then(stop => stop()); };
  }, []);

  return (
    <div className="flex h-full min-w-0 flex-col bg-zinc-950 text-zinc-100">
      {error && <div role="alert" className="flex justify-between bg-red-950 p-2 text-sm text-red-200">
        {error}<button onClick={() => setError("")}>Dismiss</button>
      </div>}
      <Suspense fallback={<>
        <WindowBar desktop={desktop} />
        <p role="status" className="m-auto text-sm text-zinc-400">Opening ce-wiki...</p>
      </>}>
        <WikiWorkspace desktop={desktop} restoreLastVault={label === "main"} visible confirmChange={confirmChange} root={root} files={files} fileNonce={nonce}
          palette={palette} setPalette={setPalette}
          onRootChange={folder => { setRoot(folder); setFiles([]); setPalette(null); }} />
      </Suspense>
    </div>
  );
}

const app = createRoot(document.getElementById("root")!);
const appearance = readAppearance();
applyAppearance(appearance.theme, appearance.colorMode);
applyZoom(readZoom(), readBaseFont());

async function start() {
  if (!desktop) return app.render(<Wiki />);
  app.render(<WindowBar desktop />);
  const [settings] = await Promise.all([useSettings.getState().load(), loadWorkspaceState()]);
  publishAppearance(settings.theme, settings.colorMode);
  applyZoom(settings.fontZoom, settings.baseFontSize);
  applyUserThemeCss(await themeCss().catch(() => ""));
  const launches = await takeCliOpen();
  const initial = launches.length ? {
    folders: launches.flatMap(launch => launch.folders),
    files: [...new Set(launches.flatMap(launch => launch.files))],
    errors: launches.flatMap(launch => launch.errors),
    forwarded: launches.some(launch => launch.forwarded),
  } : undefined;
  app.render(<Wiki initial={initial} />);
}

start().catch(reason => app.render(<>
  <WindowBar desktop={desktop} />
  <main role="alert" className="m-auto max-w-lg p-8">
    <h1>ce-wiki could not start</h1>
    <p className="my-4 text-sm text-red-300">{String(reason)}</p>
    <button className="rounded bg-zinc-800 px-3 py-2" onClick={() => location.reload()}>Try again</button>
  </main>
</>));
