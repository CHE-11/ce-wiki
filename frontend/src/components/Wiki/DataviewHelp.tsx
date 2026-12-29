import { useMemo, useState } from "react";
import { DATAVIEW_COLUMNS, dataviewProperties } from "@/lib/wiki-dataview";
import type { VaultNote } from "@/lib/wiki-index";

const examples = [
  ["Open projects", 'TABLE file.name, status\nFROM "Projects"\nWHERE status = "open"'],
  ["Recently edited notes", "LIST\nSORT file.mtime DESC\nLIMIT 10"],
];

const clauses = [
  ['FROM "Projects"', "Search a folder. Use #work for a tag or [[Plan]] for notes linking to Plan. Omit FROM to search the whole vault."],
  ['WHERE status = "open"', "Compare with =, !=, >, <, >= or <=. Join conditions with AND or OR."],
  ['WHERE contains(file.tags, "work")', "Match part of a field’s text."],
  ["FLATTEN file.tags", "Show one row per tag."],
  ["SORT file.mtime DESC", "Sort by one field, ascending (ASC) or descending (DESC)."],
  ["LIMIT 10", "Keep the first 10 rows."],
  ["GROUP BY file.folder", "Group the results by folder."],
];

export function DataviewHelp({ notes }: { notes: readonly VaultNote[] }) {
  const [open, setOpen] = useState(false);
  const properties = useMemo(() => open ? dataviewProperties(notes) : [], [open, notes]);
  return (
    <details
      id="wiki-dataview-help"
      className="max-h-[45%] shrink-0 overflow-y-auto text-xs text-zinc-400"
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary id="wiki-dataview-help-toggle" className="sticky top-0 cursor-pointer rounded bg-chrome py-1 font-medium text-zinc-300 select-none hover:text-zinc-100 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-sky-400">
        Columns and syntax
      </summary>
      {open && (
        <div id="wiki-dataview-guide" className="space-y-3 border-b border-zinc-800 py-2 leading-4 wrap-anywhere select-text [&_code]:font-mono [&_code]:text-[11px] [&_code]:text-zinc-200">
          <div id="wiki-dataview-syntax" className="space-y-1">
            <p id="wiki-dataview-start">
              Start with <code id="wiki-dataview-table-keyword">TABLE</code> and comma-separated columns, or <code id="wiki-dataview-list-keyword">LIST</code> for note titles.
              Put each optional clause on its own line.
            </p>
            {examples.map(([title, query], index) => (
              <figure id={"wiki-dataview-example-" + index} key={title} className="space-y-1 pt-1">
                <figcaption id={"wiki-dataview-caption-" + index} className="font-medium text-zinc-100">{title}</figcaption>
                <pre id={"wiki-dataview-query-example-" + index} className="rounded bg-zinc-950 p-2 font-mono text-[11px] whitespace-pre-wrap text-zinc-200 select-all">{query}</pre>
              </figure>
            ))}
          </div>
          <section id="wiki-dataview-properties" className="space-y-1">
            <h3 id="wiki-dataview-properties-title" className="font-medium text-zinc-100">Vault properties</h3>
            <p id="wiki-dataview-property-hint">
              Use the exact key from a note’s frontmatter. For example, <code id="wiki-dataview-property-example">status: open</code> adds the column <code id="wiki-dataview-property-name">status</code>.
              Use <code id="wiki-dataview-nested-example">meta.owner</code> for a nested key or <code id="wiki-dataview-length-example">tags.length</code> to count items in a list.
            </p>
            {properties.length ? (
              <div id="wiki-dataview-property-list" className="flex flex-wrap gap-x-3 gap-y-1">
                {properties.map(name => <code id={"wiki-dataview-property-key-" + name} key={name} className="select-all">{name}</code>)}
              </div>
            ) : <p id="wiki-dataview-properties-empty">No properties found in this vault.</p>}
          </section>
          <section id="wiki-dataview-columns" className="space-y-1">
            <h3 id="wiki-dataview-columns-title" className="font-medium text-zinc-100">Built-in columns</h3>
            <dl id="wiki-dataview-column-list" className="space-y-1">
              {DATAVIEW_COLUMNS.map(({ name, description }) => (
                <div id={"wiki-dataview-column-" + name} key={name} className="flex flex-wrap items-baseline gap-x-2">
                  <dt id={"wiki-dataview-field-" + name} className="min-w-25"><code id={"wiki-dataview-key-" + name} className="select-all">{name}</code></dt>
                  <dd id={"wiki-dataview-description-" + name}>{description}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section id="wiki-dataview-clauses" className="space-y-1">
            <h3 id="wiki-dataview-clauses-title" className="font-medium text-zinc-100">Optional clauses</h3>
            {clauses.map(([syntax, hint], index) => (
              <p id={"wiki-dataview-clause-" + index} key={syntax}>
                <code id={"wiki-dataview-syntax-" + index} className="block select-all">{syntax}</code>
                {hint}
              </p>
            ))}
          </section>
        </div>
      )}
    </details>
  );
}
