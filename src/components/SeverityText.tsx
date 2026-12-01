import { DAMAGE_LABELS, type DamageSeverityLevel } from '../types';

export function SeverityIndicator({ level }: { level: DamageSeverityLevel }) {
  const styles: Record<DamageSeverityLevel, { color: string; glyph: string }> = {
    1: { color: 'text-emerald-400', glyph: '●' },
    2: { color: 'text-cyan-400', glyph: '◐' },
    3: { color: 'text-amber-400', glyph: '▲' },
    4: { color: 'text-orange-400', glyph: '◆' },
    5: { color: 'text-red-400', glyph: '✖' },
  };
  const s = styles[level] ?? styles[3];
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs font-medium ${s.color}`}>
      <span aria-hidden="true">{s.glyph}</span>
      <span>
        Level {level} · {DAMAGE_LABELS[level]}
      </span>
    </span>
  );
}

export function PriorityIndicator({
  level,
  score,
}: {
  level: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';
  score?: number;
}) {
  const color =
    level === 'CRITICAL'
      ? 'text-red-400'
      : level === 'HIGH'
      ? 'text-orange-400'
      : level === 'MODERATE'
      ? 'text-amber-400'
      : 'text-cyan-400';

  const glyph = level === 'CRITICAL' ? '✖' : level === 'HIGH' ? '▲' : '●';

  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold ${color}`}>
      <span aria-hidden="true">{glyph}</span>
      <span>{level}</span>
      {score !== undefined && <span className="text-slate-400">· {score.toFixed(1)}/100</span>}
    </span>
  );
}

export function AccessibilityText({
  status,
}: {
  status: 'ACCESSIBLE' | 'PARTIALLY_BLOCKED' | 'SEVERELY_RESTRICTED' | 'ISOLATED';
}) {
  const map = {
    ACCESSIBLE: { text: 'Accessible', color: 'text-emerald-400', glyph: '●' },
    PARTIALLY_BLOCKED: { text: 'Partially Blocked', color: 'text-amber-400', glyph: '◐' },
    SEVERELY_RESTRICTED: { text: 'Severely Restricted', color: 'text-orange-400', glyph: '▲' },
    ISOLATED: { text: 'Isolated (Air/Boat Only)', color: 'text-red-400', glyph: '✖' },
  };
  const item = map[status] ?? map.PARTIALLY_BLOCKED;
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs ${item.color}`}>
      <span aria-hidden="true">{item.glyph}</span>
      <span>{item.text}</span>
    </span>
  );
}
