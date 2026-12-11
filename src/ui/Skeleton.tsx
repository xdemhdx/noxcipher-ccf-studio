// Skeleton placeholders shown while something loads. Decorative only: screen readers get one
// polite status message instead of the shapes.

const WIDTHS = [62, 44, 78, 36, 70, 52, 84, 40, 66, 58, 74, 32, 60, 48];

/** w: a number is pixels, a string is any CSS width (e.g. '60%'). */
export function Skel({ w, h = 10, className = '', round = false }: { w?: number | string; h?: number; className?: string; round?: boolean }) {
  return <span aria-hidden="true" className={`skel ${round ? 'skel-round' : ''} ${className}`} style={{ width: typeof w === 'number' ? `${w}px` : w ?? '100%', height: h }} />;
}

function Status({ label }: { label: string }) {
  return <span className="sr-only" role="status" aria-live="polite">{label}</span>;
}

/** Lines of code with a gutter, indented like formatted JSON. */
export function CodeSkeleton({ lines = 14, label = 'Loading' }: { lines?: number; label?: string }) {
  return (
    <div className="h-full overflow-hidden bg-code px-3 py-3">
      <Status label={label} />
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="flex h-[19px] items-center gap-4">
          <Skel w={18} h={8} className="shrink-0 opacity-50" />
          <div className="flex flex-1 items-center" style={{ paddingLeft: `${i === 0 || i === lines - 1 ? 0 : (i % 4 === 0 ? 1 : 2) * 16}px` }}>
            <Skel w={i === 0 || i === lines - 1 ? 10 : `${WIDTHS[i % WIDTHS.length] * 0.6}%`} h={8} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Pass/fail check list placeholder. */
export function ChecksSkeleton({ rows = 7, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-4 p-4">
      <Status label={label} />
      <div className="flex items-center gap-2"><Skel w={44} h={18} /><Skel w={220} h={10} /></div>
      <div className="divide-y divide-line rounded-lg border border-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-2.5 px-3 py-2.5">
            <Skel w={14} h={14} round className="shrink-0" />
            <div className="flex-1 space-y-1.5"><Skel w={`${WIDTHS[i] * 0.55}%`} h={9} />{i % 3 === 1 && <Skel w={`${WIDTHS[i + 3] * 0.8}%`} h={7} className="opacity-60" />}</div>
          </div>
        ))}
      </div>
      <div className="flex gap-2"><Skel w={130} h={26} /><Skel w={170} h={26} /></div>
    </div>
  );
}
