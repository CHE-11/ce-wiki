import { ExternalLink, FileText, Globe, Link2 } from "lucide-react";
import { createContext, useContext, type ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";
import { isExternalNoteLink } from "@/lib/wiki-links";
import { DEFAULT_VAULT_SETTINGS, type VaultSettings } from "@/lib/wiki-vault";

type LinkSettings = Pick<VaultSettings, "externalLinkStyle" | "externalLinkIcon" | "internalLinkStyle" | "internalLinkIcon">;
export const NoteLinkSettings = createContext<LinkSettings>(DEFAULT_VAULT_SETTINGS);

const icons = { none: null, external: ExternalLink, link: Link2, globe: Globe, note: FileText };

function linkAppearance(settings: LinkSettings, external: boolean, missing = false) {
  const style = external ? settings.externalLinkStyle : settings.internalLinkStyle;
  const Icon = icons[external ? settings.externalLinkIcon : settings.internalLinkIcon];
  return {
    className: cn(
      missing ? "text-amber-300" : style !== "plain" && "text-sky-400 hover:text-sky-300",
      style === "underlined" ? "underline underline-offset-2" : "hover:underline",
      style === "bold" && "font-bold",
      style === "highlighted" && "rounded-sm bg-sky-400/15 px-0.5",
    ),
    icon: Icon && <Icon aria-hidden="true" size="0.9em" className="pointer-events-none ml-0.5 inline-block align-[-0.1em]" />,
  };
}

export function NoteLink({ href, children, missing, editing, className, ...props }: ComponentPropsWithoutRef<"a"> & { missing?: boolean; editing?: boolean }) {
  const appearance = linkAppearance(useContext(NoteLinkSettings), isExternalNoteLink(href ?? ""), missing);
  if (editing) return <span className={cn("contents", appearance.className)}>{children}</span>;
  return (
    <a {...props} href={href} className={cn(appearance.className, className)}>
      {children}{href && appearance.icon}
    </a>
  );
}

export function LinkPreview({ settings }: { settings: LinkSettings }) {
  const external = linkAppearance(settings, true);
  const internal = linkAppearance(settings, false);
  return (
    <p id="wiki-settings-link-preview" className="mt-2 rounded-md border border-zinc-800 bg-zinc-950/40 px-3 py-2 text-sm text-zinc-200">
      See <span className={internal.className}>Project notes{internal.icon}</span> or visit{" "}
      <span className={external.className}>example.com{external.icon}</span>.
    </p>
  );
}
