import { useLayoutEffect, useState } from "react";
import {
  Archive, Bell, BookOpen, Bookmark, Box, Briefcase, Calendar, CalendarDays, ChartBar, Check,
  ChevronDown, CircleCheck, ClipboardList, Clock, Code, Database, FileText, Flag, Folder,
  FolderOpen, Gauge, Hash, Heart, House, Inbox, Layers, LayoutDashboard, Lightbulb, List,
  ListChecks, ListTodo, MapPin, MessageSquare, Music, Notebook, Paperclip, Pin, Rocket,
  Search, Settings, Star, Table2, Tag, Tags, Target, Timer, Users, Wallet, Zap,
} from "lucide-react";

const icons = {
  Table: Table2, List, Checklist: ListChecks, Tasks: ListTodo, Calendar, Star, Bookmark, Pin,
  Archive, Bell, Book: BookOpen, Box, Briefcase, "Calendar days": CalendarDays, "Bar chart": ChartBar,
  Check, "Circle check": CircleCheck, Clipboard: ClipboardList, Clock, Code, Database,
  Dashboard: LayoutDashboard, File: FileText, Flag, Folder, "Folder open": FolderOpen, Gauge,
  Hash, Heart, Home: House, Inbox, Layers, Lightbulb, "Map pin": MapPin, Message: MessageSquare,
  Music, Notebook, Paperclip, Rocket, Search, Settings, Tag, Tags, Target, Timer, Users, Wallet, Zap,
};
const options = Object.entries(icons);

export function dataviewIcon(name?: string) {
  return options.find(([label]) => label === name)?.[1] ?? icons.Table;
}

export function DataviewIconSelect({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [search, setSearch] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const open = search !== null;
  const filter = search?.trim().toLowerCase();
  const matches = filter ? options.filter(([name]) => name.toLowerCase().includes(filter)) : options;
  const Icon = dataviewIcon(value);
  const id = "wiki-dataview-panel-icon";
  const activeId = open && matches[index] ? id + "-" + index : undefined;

  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId, filter]);

  function expand() {
    setSearch("");
    setIndex(options.findIndex(([name]) => name === value));
  }

  function choose(name: string) {
    onChange(name);
    setSearch(null);
  }

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-xs text-zinc-400">Icon</label>
      <div className="relative">
        <Icon size={16} aria-hidden="true" className="pointer-events-none absolute top-2 left-2.5 text-zinc-300" />
        <input id={id} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={open}
          aria-controls={open ? id + "-list" : undefined} aria-activedescendant={activeId}
          className="h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-9 text-sm text-zinc-100 outline-none focus:border-sky-500"
          placeholder="Search icons…" value={search ?? value}
          onFocus={expand} onClick={() => { if (!open) expand(); }} onBlur={() => setSearch(null)}
          onChange={event => { setSearch(event.target.value); setIndex(0); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (!open) expand();
              else if (matches.length) setIndex((index + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
            } else if (open && event.key === "Enter") {
              event.preventDefault();
              if (matches[index]) choose(matches[index][0]);
            } else if (open && event.key === "Escape") {
              event.stopPropagation();
              event.preventDefault();
              setSearch(null);
            }
          }} />
        <ChevronDown size={15} aria-hidden="true" className="pointer-events-none absolute top-2 right-2.5 text-zinc-400" />
      </div>
      {open && (
        <div id={id + "-list"} role="listbox" aria-label="Icons"
          className="inset-x-0 top-full z-10 mt-1 max-h-[min(11rem,32vh)] overflow-auto rounded-md border border-zinc-700 bg-zinc-950 p-1 shadow-lg [@media(min-height:400px)]:absolute">
          {matches.map(([name, ItemIcon], i) => (
            <div key={name} id={id + "-" + i} role="option" aria-selected={name === value}
              className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-zinc-200 ${index === i ? "bg-zinc-800" : "hover:bg-zinc-900"}`}
              onMouseDown={event => event.preventDefault()} onClick={() => choose(name)}>
              <ItemIcon size={16} aria-hidden="true" />{name}
              {name === value && <Check size={14} aria-hidden="true" className="ml-auto text-sky-400" />}
            </div>
          ))}
          {!matches.length && <p role="status" className="p-2 text-xs text-zinc-400">No matching icons.</p>}
        </div>
      )}
    </div>
  );
}
