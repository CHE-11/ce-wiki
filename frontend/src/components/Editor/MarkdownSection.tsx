import { ChevronRight } from "lucide-react";
import { Children, cloneElement, createContext, isValidElement, useContext, type ComponentPropsWithoutRef } from "react";
import type { ExtraProps } from "react-markdown";
import { cn } from "../../lib/cn";

type FoldContext = {
  id: string;
  offset: number;
  continues: boolean;
  folded: ReadonlySet<number>;
  toggle: (line: number) => void;
};

export const MarkdownFolds = createContext<FoldContext | null>(null);

export function MarkdownSection({ node, children, ...props }: ComponentPropsWithoutRef<"section"> & ExtraProps) {
  const context = useContext(MarkdownFolds);
  const start = node?.properties["data-md-section"];
  if (!context || typeof start !== "number") return <section id={props.id} {...props}>{children}</section>;

  const line = start + context.offset;
  const id = context.id + "-section-" + line;
  const [heading, ...body] = Children.toArray(children);
  const canFold = body.some(child => typeof child !== "string" || child.trim()) ||
    (context.continues && node?.properties["data-md-trailing"] === true);
  const collapsed = canFold && context.folded.has(line);
  const title = String(node?.properties["data-md-title"] || "section");
  const label = (collapsed ? "Expand " : "Collapse ") + title;

  return (
    <section id={id} className="mt-3 first:mt-0 [&>:first-child]:relative [&:not(:first-child):has(>h1,>h2)]:mt-4">
      {/* Inherit the heading's line height so the toggle stays centered on its first line. */}
      {canFold && isValidElement<ComponentPropsWithoutRef<"h1">>(heading) ? cloneElement(
        heading,
        { "aria-label": heading.props["aria-label"] ?? title },
        heading.props.children,
        <button
          id={id + "-toggle"}
          type="button"
          title={label}
          aria-label={label}
          aria-expanded={!collapsed}
          aria-controls={id + "-body"}
          className={cn("absolute top-[0.5lh] -left-5 -translate-x-[2px] -translate-y-1/2 flex size-5 cursor-pointer items-center justify-center rounded hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-1 focus-visible:outline-sky-400",
            collapsed ? "text-zinc-200" : "text-zinc-500")}
          onClick={() => context.toggle(line)}
        >
          <ChevronRight id={id + "-icon"} aria-hidden size={14} className={cn(!collapsed && "rotate-90")} />
        </button>
      ) : heading}
      <div id={id + "-body"} data-md-body={line} hidden={collapsed}>{body}</div>
    </section>
  );
}
