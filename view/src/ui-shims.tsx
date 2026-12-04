import * as React from "react";

export type ExploreKind = "task" | "begin" | "goal" | "intent" | "fact" | "finding" | "hint" | "digest";
export interface TaskNode {
  id: string;
  type: ExploreKind;
  payload?: string;
  priority: number;
  state: string;
  origin: string;
  ts: string;
  source_task_id?: string;
  inherited?: boolean;
  delete_reason?: string;
}
export interface Edge {
  src: string;
  dst: string;
  rel: string;
}

export const intlLocale = typeof navigator === "undefined" ? "en-US" : navigator.language;
export function t(text: string, values?: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? `{${key}}`));
}
export function cn(...items: Array<string | undefined | false | null>): string {
  return items.filter(Boolean).join(" ");
}

export type Tone = "red" | "amber" | "slate";
export const toneClasses: Record<Tone, string> = {
  red: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  slate: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};

export function Badge({ children, className, title }: React.PropsWithChildren<{ variant?: string; className?: string; title?: string }>) {
  return <span className={cn("inline-flex items-center rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600", className)} title={title}>{children}</span>;
}

export function StatusBadge({ domain: _domain, value, dot, className }: {
  domain: "goal" | "intent"; value: string; dot?: boolean; className?: string;
}) {
  const positive = /^(active|running|done|complete|completed|proved)$/i.test(value);
  const negative = /^(blocked|failed|exhausted|deleted|cancelled)$/i.test(value);
  const color = positive ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
    : negative ? "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  return <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium", color, className)}>
    {dot && <span className="size-1.5 rounded-full bg-current" />}{value}
  </span>;
}

export function ScrollArea({ children, className }: React.PropsWithChildren<{ className?: string }>) {
  return <div className={cn("overflow-auto", className)}>{children}</div>;
}

const SheetContext = React.createContext<(() => void) | null>(null);
export function Sheet({ open, onOpenChange, children }: React.PropsWithChildren<{
  open: boolean; onOpenChange: (open: boolean) => void;
}>) {
  if (!open) return null;
  return <SheetContext.Provider value={() => onOpenChange(false)}>
    <div className="fixed inset-0 z-40 bg-slate-950/25" onClick={() => onOpenChange(false)} />
    {children}
  </SheetContext.Provider>;
}

export function SheetContent({ children, className, side: _side }: React.PropsWithChildren<{
  className?: string; side?: string;
}>) {
  const close = React.useContext(SheetContext);
  return <div className={cn("fixed inset-y-0 right-0 z-50 w-full max-w-md border-l border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900", className)}>
    <button type="button" onClick={() => close?.()} className="absolute top-3 right-3 z-10 rounded-md px-2 py-1 text-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close details">×</button>
    {children}
  </div>;
}
export function SheetHeader({ children, className }: React.PropsWithChildren<{ className?: string }>) {
  return <header className={className}>{children}</header>;
}
export function SheetTitle({ children, className }: React.PropsWithChildren<{ className?: string }>) {
  return <h2 className={cn("text-base font-semibold text-slate-800 dark:text-slate-100", className)}>{children}</h2>;
}
