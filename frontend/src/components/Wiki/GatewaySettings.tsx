import { KeyRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { clearGatewayKey, gatewayModels, gatewayStatus, saveGatewayKey, type GatewayModel } from "@/lib/gateway-client";

export function useGateway(visible: boolean) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [catalog, setCatalog] = useState<GatewayModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const refresh = useCallback(async (change?: () => Promise<void>) => {
    const id = ++revision.current;
    setLoading(true);
    setError("");
    try {
      await change?.();
      const status = await gatewayStatus();
      if (revision.current !== id) return;
      setConfigured(status);
      const models = status ? await gatewayModels() : [];
      if (revision.current === id) {
        setCatalog(models.map(row => ({ ...row, inputPerMillion: row.inputPerMillion ?? NaN, outputPerMillion: row.outputPerMillion ?? NaN })));
      }
    } catch (reason) {
      if (revision.current === id) {
        setCatalog([]);
        setError(String(reason));
      }
    } finally {
      if (revision.current === id) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (visible) void refresh();
    return () => { revision.current++; };
  }, [visible, refresh]);
  return { configured, catalog, loading, error, refresh };
}

export function GatewaySettings({ gateway, running }: { gateway: ReturnType<typeof useGateway>; running: boolean }) {
  const { configured, loading, error, refresh } = gateway;
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const open = expanded || configured === false || Boolean(error);
  return (
    <div id="wiki-gateway" className="shrink-0 border-b border-zinc-800 px-2 py-1 text-xs text-zinc-300">
      <button id="wiki-gateway-toggle" type="button" className="flex w-full items-center gap-1.5 rounded py-1 hover:text-zinc-100 focus-visible:outline focus-visible:outline-sky-400"
        aria-expanded={open} onClick={() => setExpanded(!expanded)}>
        <KeyRound size={13} /> Vercel AI Gateway
        <span className="ml-auto text-[11px] text-zinc-400">{loading ? "Loading…" : configured ? open ? "Key saved" : "Manage key" : "Setup"}</span>
      </button>
      {open && <form id="wiki-gateway-form" className="flex flex-col gap-2 pb-2" onSubmit={event => {
        event.preventDefault();
        const value = input.current?.value.trim();
        if (!value || loading || running) return;
        if (input.current) input.current.value = "";
        setExpanded(false);
        void refresh(() => saveGatewayKey(value));
      }}>
        <label htmlFor="wiki-gateway-key" className="text-[11px] text-zinc-400">Your API key is stored in this device’s credential manager for ce-wiki.</label>
        <input id="wiki-gateway-key" ref={input} type="password" autoComplete="new-password" spellCheck={false} required disabled={running || loading}
          placeholder={configured ? "Replacement API key" : "Vercel AI Gateway API key"} className="h-7 rounded border border-zinc-700 bg-zinc-950 px-2 text-zinc-100 focus-visible:outline focus-visible:outline-sky-400" />
        <div className="flex flex-wrap gap-2">
          <button id="wiki-gateway-save" disabled={running || loading} className="rounded bg-zinc-100 px-2 py-1 text-zinc-900 disabled:opacity-50">{configured ? "Replace key" : "Save key"}</button>
          {configured && <button id="wiki-gateway-remove" disabled={running || loading} type="button" onClick={() => void refresh(clearGatewayKey)} className="hover:text-red-300">Remove key</button>}
          {(configured || error) && <button id="wiki-gateway-refresh" disabled={running || loading} type="button" onClick={() => void refresh()} className="ml-auto hover:text-zinc-100">Refresh</button>}
        </div>
        {error && <p role="alert" className="text-amber-300">{error}</p>}
      </form>}
    </div>
  );
}
