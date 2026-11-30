import { LABELS } from '../lib/labels.ts';
import type { Label } from '../lib/labels.ts';

/** The shape for a label. Matches the marks on the map. */
export function Mark({ label, size = 16 }: { label: Label; size?: number }) {
  const color = LABELS[label].color;
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true" className="inline-block shrink-0 align-[-0.15em]">
      {label === 'PROVEN' && (
        <>
          <circle r="10" fill="none" stroke={color} strokeWidth="2" opacity="0.75" />
          <circle r="6" fill={color} />
        </>
      )}
      {label === 'POSSIBLE' && <circle r="7" fill="none" stroke={color} strokeWidth="2.6" />}
      {label === 'UNSTABLE' && <path d="M0-9 9 7H-9Z" fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" />}
      {label === 'UNKNOWN' && (
        <g fill="none" stroke={color}>
          <rect x="-8" y="-8" width="16" height="16" strokeWidth="2.2" />
          <path d="M-8 2-2 8M-8-6 6 8M-2-8 8 2" strokeWidth="1.6" />
        </g>
      )}
      {label === 'NO KNOWN PATH' && <circle r="3.6" fill={color} />}
    </svg>
  );
}

export function LabelTag({ label, className = '' }: { label: Label; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap align-middle font-medium ${className}`} style={{ color: LABELS[label].color }}>
      <Mark label={label} />
      {LABELS[label].text}
    </span>
  );
}
