import { useEffect, useRef } from "react";
import { monaco, setupMonaco } from "@/lib/monaco/setup";
import { MONACO_THEME } from "@/lib/monaco/theme";

export function FileDiff({ before, after, id = "single-diff" }: { before: string; after: string; id?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setupMonaco();
    const original = monaco.editor.createModel(before);
    const modified = monaco.editor.createModel(after);
    const diff = monaco.editor.createDiffEditor(host.current!, {
      theme: MONACO_THEME, automaticLayout: true, readOnly: true, renderSideBySide: false,
    });
    diff.setModel({ original, modified });
    return () => {
      diff.dispose();
      original.dispose();
      modified.dispose();
    };
  }, [before, after]);
  return <div id={id} className="min-h-0 flex-1" ref={host}/>;
}

