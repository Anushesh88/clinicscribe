import { memo } from 'react';
// FDI tooth chart (SVG). Rows as seen facing the patient: 18…11 | 21…28 over 48…41 | 31…38.
import type { KeyboardEvent } from 'react';
import { FDI_LOWER, FDI_UPPER, TOOTH_STATUS_LABEL } from '../../../shared/types.ts';
import type { ToothEntry, ToothStatus } from '../../../shared/types.ts';

type ToothKind = 'incisor' | 'canine' | 'premolar' | 'molar';

const SLOT = 44;
const MID_GAP = 14;
const PAD = 6;
const TOOTH_H = 54;
const ROW1_Y = 18;
const NUM1_Y = ROW1_Y + TOOTH_H + 17;
const MID_Y = NUM1_Y + 11;
const ROW2_Y = MID_Y + 16;
const NUM2_Y = ROW2_Y + TOOTH_H + 17;
const VB_W = PAD * 2 + SLOT * 16 + MID_GAP;
const VB_H = NUM2_Y + 8;

const WIDTH: Record<ToothKind, number> = { incisor: 28, canine: 30, premolar: 32, molar: 40 };

export const STATUS_STYLE: Record<ToothStatus, { fill: string; stroke: string; dash?: string; width?: number }> = {
  healthy: { fill: '#ffffff', stroke: '#94a3b8' },
  caries: { fill: '#ef4444', stroke: '#b91c1c' },
  filled: { fill: '#3b82f6', stroke: '#1d4ed8' },
  missing: { fill: '#e5e7eb', stroke: '#9ca3af' },
  rct_planned: { fill: '#f97316', stroke: '#c2410c' },
  rct_done: { fill: '#fbbf24', stroke: '#b45309' },
  crown_planned: { fill: '#ffffff', stroke: '#7c3aed', width: 3 },
  crown: { fill: '#8b5cf6', stroke: '#5b21b6' },
  extraction_planned: { fill: '#475569', stroke: '#0f172a', dash: '4 3', width: 2 },
};

export const STATUS_ORDER: ToothStatus[] = [
  'healthy',
  'caries',
  'filled',
  'missing',
  'rct_planned',
  'rct_done',
  'crown_planned',
  'crown',
  'extraction_planned',
];

function toothKind(t: string): ToothKind {
  const p = Number(t[1]);
  if (p <= 2) return 'incisor';
  if (p === 3) return 'canine';
  if (p <= 5) return 'premolar';
  return 'molar';
}

/** Tooth outline in a w×h box, crown at the top (lower-jaw orientation). */
function toothPath(kind: ToothKind, w: number, h: number): string {
  const f = (n: number) => Math.round(n * 10) / 10;
  const ch = h * 0.5;
  const d: string[] = [];
  d.push(`M ${f(w * 0.16)} ${f(ch)}`);
  d.push(`C ${f(w * -0.02)} ${f(ch * 0.72)} 0 ${f(h * 0.08)} ${f(w * 0.2)} ${f(h * 0.03)}`);
  if (kind === 'molar') {
    d.push(`Q ${f(w * 0.35)} ${f(h * 0.11)} ${f(w * 0.5)} ${f(h * 0.04)} Q ${f(w * 0.65)} ${f(h * 0.11)} ${f(w * 0.8)} ${f(h * 0.03)}`);
  } else if (kind === 'premolar') {
    d.push(`Q ${f(w * 0.5)} ${f(h * -0.03)} ${f(w * 0.8)} ${f(h * 0.03)}`);
  } else if (kind === 'canine') {
    d.push(`L ${f(w * 0.5)} ${f(h * -0.04)} L ${f(w * 0.8)} ${f(h * 0.03)}`);
  } else {
    d.push(`L ${f(w * 0.8)} ${f(h * 0.03)}`);
  }
  d.push(`C ${f(w)} ${f(h * 0.08)} ${f(w * 1.02)} ${f(ch * 0.72)} ${f(w * 0.84)} ${f(ch)}`);
  if (kind === 'molar') {
    d.push(
      `L ${f(w * 0.8)} ${f(h * 0.94)} Q ${f(w * 0.72)} ${f(h)} ${f(w * 0.64)} ${f(h * 0.93)} L ${f(w * 0.5)} ${f(ch + (h - ch) * 0.28)} L ${f(w * 0.36)} ${f(h * 0.93)} Q ${f(w * 0.28)} ${f(h)} ${f(w * 0.2)} ${f(h * 0.94)} Z`,
    );
  } else {
    d.push(`L ${f(w * 0.62)} ${f(h * 0.95)} Q ${f(w * 0.5)} ${f(h * 1.02)} ${f(w * 0.38)} ${f(h * 0.95)} Z`);
  }
  return d.join(' ');
}

const PATHS: Record<ToothKind, string> = {
  incisor: toothPath('incisor', WIDTH.incisor, TOOTH_H),
  canine: toothPath('canine', WIDTH.canine, TOOTH_H),
  premolar: toothPath('premolar', WIDTH.premolar, TOOTH_H),
  molar: toothPath('molar', WIDTH.molar, TOOTH_H),
};

function slotX(index: number): number {
  return PAD + index * SLOT + (index >= 8 ? MID_GAP : 0);
}

export interface ToothChartProps {
  teeth: Record<string, ToothEntry>;
  size?: 'full' | 'mini';
  /** Click a tooth to set its status manually. Omit for a read-only chart. */
  onToothClick?: (tooth: string) => void;
  /** Bumps per tooth when it changes, so the pulse animation replays. */
  ticks?: Record<string, number>;
  isChanged?: (tooth: string) => boolean;
  focusTooth?: string | null;
  selectedTooth?: string | null;
  showLegend?: boolean;
  label?: string;
}

function toothTitle(tooth: string, e: ToothEntry | undefined): string {
  if (!e) return `Tooth ${tooth}: no findings`;
  const parts = [`Tooth ${tooth}: ${TOOTH_STATUS_LABEL[e.status]}`];
  if (e.findings.length) parts.push(e.findings.join(', '));
  if (e.needsConfirm) parts.push(`needs your check${e.ask ? ` (${e.ask})` : ''}`);
  return parts.join(' — ');
}

export const ToothChart = memo(function ToothChart({
  teeth,
  size = 'full',
  onToothClick,
  ticks,
  isChanged,
  focusTooth,
  selectedTooth,
  showLegend = size === 'full',
  label = 'FDI tooth chart',
}: ToothChartProps) {
  const mini = size === 'mini';
  const interactive = !!onToothClick && !mini;

  const renderTooth = (tooth: string, index: number, upper: boolean) => {
    const e = teeth[tooth];
    const status: ToothStatus = e?.status ?? 'healthy';
    const style = STATUS_STYLE[status];
    const kind = toothKind(tooth);
    const w = WIDTH[kind];
    const x0 = slotX(index);
    const tx = x0 + (SLOT - w) / 2;
    const rowY = upper ? ROW1_Y : ROW2_Y;
    const changed = isChanged?.(tooth) ?? false;
    const tick = ticks?.[tooth] ?? 0;
    const cls = ['tooth-slot'];
    if (changed) cls.push('changed');
    if (e?.needsConfirm) cls.push('needs-confirm');
    if (focusTooth === tooth) cls.push('is-focus');
    if (selectedTooth === tooth) cls.push('is-selected');
    if (e) cls.push('has-entry');
    if (interactive) cls.push('interactive');
    const rct = status === 'rct_planned' || status === 'rct_done';

    const onKey = (ev: KeyboardEvent<SVGGElement>) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        onToothClick?.(tooth);
      }
    };

    return (
      <g
        key={`${tooth}:${tick}`}
        className={cls.join(' ')}
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? `${toothTitle(tooth, e)}. Activate to set status.` : undefined}
        onClick={interactive ? () => onToothClick?.(tooth) : undefined}
        onKeyDown={interactive ? onKey : undefined}
      >
        <title>{toothTitle(tooth, e)}</title>
        <rect className="tooth-hit" x={x0 + 1} y={rowY - 9} width={SLOT - 2} height={TOOTH_H + 32} rx={8} />
        <g transform={`translate(${tx} ${rowY})`}>
          <g className="tooth-anim">
            <g transform={upper ? `translate(0 ${TOOTH_H}) scale(1 -1)` : undefined}>
              <path
                d={PATHS[kind]}
                fill={style.fill}
                stroke={style.stroke}
                strokeWidth={style.width ?? 1.6}
                strokeDasharray={style.dash}
                strokeLinejoin="round"
              />
              {rct && (
                <line
                  x1={w / 2}
                  y1={TOOTH_H * 0.42}
                  x2={w / 2}
                  y2={TOOTH_H * 0.9}
                  stroke="#ffffff"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                  strokeDasharray={status === 'rct_planned' ? '3 3' : undefined}
                />
              )}
            </g>
            {status === 'missing' && (
              <g stroke="#64748b" strokeWidth={2.6} strokeLinecap="round">
                <line x1={w * 0.12} y1={6} x2={w * 0.88} y2={TOOTH_H - 6} />
                <line x1={w * 0.88} y1={6} x2={w * 0.12} y2={TOOTH_H - 6} />
              </g>
            )}
          </g>
        </g>
        {(!mini || e) && (
          <text className="tooth-num" x={x0 + SLOT / 2} y={upper ? NUM1_Y : NUM2_Y} textAnchor="middle">
            {tooth}
          </text>
        )}
        {e?.needsConfirm && (
          <g className="tooth-badge">
            <circle cx={x0 + SLOT - 8} cy={rowY - 3} r={8.5} fill="#facc15" stroke="#a16207" strokeWidth={1.4} />
            <text x={x0 + SLOT - 8} y={rowY + 1.2} textAnchor="middle" fontSize={12} fontWeight={700} fill="#422006">
              ?
            </text>
          </g>
        )}
      </g>
    );
  };

  const mid = PAD + SLOT * 8 + MID_GAP / 2;

  return (
    <figure className={`tooth-chart ${mini ? 'tooth-chart-mini' : ''}`}>
      {!mini && (
        <div className="chart-orient" aria-hidden="true">
          <span>Patient&rsquo;s right</span>
          <span>Upper</span>
          <span>Patient&rsquo;s left</span>
        </div>
      )}
      <svg viewBox={`0 0 ${VB_W} ${VB_H}`} role="group" aria-label={label} className="tooth-svg">
        <line x1={mid} y1={4} x2={mid} y2={VB_H - 4} className="chart-midline" />
        <line x1={PAD} y1={MID_Y} x2={VB_W - PAD} y2={MID_Y} className="chart-midline" />
        {FDI_UPPER.map((t, i) => renderTooth(t, i, true))}
        {FDI_LOWER.map((t, i) => renderTooth(t, i, false))}
      </svg>
      {!mini && (
        <div className="chart-orient chart-orient-bottom" aria-hidden="true">
          <span />
          <span>Lower</span>
          <span />
        </div>
      )}
      {showLegend && <ChartLegend />}
    </figure>
  );
});

export function StatusSwatch({ status, size = 14 }: { status: ToothStatus; size?: number }) {
  const s = STATUS_STYLE[status];
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" className="swatch">
      <rect
        x={1.2}
        y={1.2}
        width={11.6}
        height={11.6}
        rx={3}
        fill={s.fill}
        stroke={s.stroke}
        strokeWidth={s.width ? 2 : 1.4}
        strokeDasharray={s.dash ? '2.5 1.5' : undefined}
      />
      {status === 'missing' && <path d="M4 4l6 6M10 4l-6 6" stroke="#64748b" strokeWidth={1.6} strokeLinecap="round" />}
    </svg>
  );
}

function ChartLegend() {
  return (
    <figcaption className="chart-legend">
      {STATUS_ORDER.map((s) => (
        <span key={s} className="legend-item">
          <StatusSwatch status={s} />
          {TOOTH_STATUS_LABEL[s]}
        </span>
      ))}
      <span className="legend-item">
        <span className="q-badge q-badge-sm" aria-hidden="true">
          ?
        </span>
        Needs your check
      </span>
    </figcaption>
  );
}

/** Small panel under the chart to set a tooth's status by tap. */
export function ToothStatusPicker({
  tooth,
  current,
  onPick,
  onClose,
}: {
  tooth: string;
  current: ToothStatus;
  onPick: (s: ToothStatus) => void;
  onClose: () => void;
}) {
  return (
    <div className="status-picker" role="group" aria-label={`Set status for tooth ${tooth}`}>
      <div className="status-picker-head">
        <strong>Tooth {tooth}</strong>
        <span className="muted">Set status</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="status-picker-grid">
        {STATUS_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            className={`status-opt ${s === current ? 'is-current' : ''}`}
            aria-pressed={s === current}
            onClick={() => onPick(s)}
          >
            <StatusSwatch status={s} size={16} />
            {TOOTH_STATUS_LABEL[s]}
          </button>
        ))}
      </div>
    </div>
  );
}
