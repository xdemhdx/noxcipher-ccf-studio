import {
  ArrowLeftRight, ArrowRightLeft, BookOpen, Braces, CalendarRange, Clock, CodeXml, FileBraces, FileCode, FileKey, Globe, Key, KeyRound,
  LayoutPanelLeft, Link, LinkHorizontal, ListOrdered, ListTree, LockOpen, MousePointerClick, Plug, RefreshCw, Route, Rows3, Server,
  ShieldCheck, SlidersHorizontal, Table2, Ticket, Timer, Variable, Workflow, Boxes, type LucideIcon,
} from 'lucide-react';

const MAP: Record<string, LucideIcon> = {
  ArrowLeftRight, ArrowRightLeft, BookOpen, Braces, CalendarRange, Clock, CodeXml, FileBraces, FileCode, FileKey, Globe, Key, KeyRound,
  LayoutPanelLeft, Link, LinkHorizontal, ListOrdered, ListTree, LockOpen, MousePointerClick, Plug, RefreshCw, Route, Rows3, Server,
  ShieldCheck, SlidersHorizontal, Table2, Ticket, Timer, Variable, Workflow,
};

export function NodeIcon({ name, size = 14, className }: { name: string; size?: number; className?: string }) {
  const I = MAP[name] ?? Boxes;
  return <I size={size} strokeWidth={1.75} className={className} />;
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width={size} height={size} className="text-text" aria-hidden="true"><use href="#nx-mark" /></svg>
      <span className="text-[15px] font-semibold tracking-[-0.01em]">nox<span className="text-muted font-medium">cipher</span></span>
    </span>
  );
}
