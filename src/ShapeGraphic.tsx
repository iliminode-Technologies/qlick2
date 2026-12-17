import type { ShapeKind } from './types'

export default function ShapeGraphic({ kind, fill, stroke, strokeWidth }: { kind: ShapeKind; fill: string; stroke: string; strokeWidth: number }) {
  if (kind === 'line') {
    return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="7" y1="50" x2="93" y2="50" stroke={strokeWidth > 0 ? stroke : fill} strokeWidth={Math.max(strokeWidth, 5)} strokeLinecap="round" /></svg>
  }

  const outline = strokeWidth > 0 ? { stroke, strokeWidth, strokeLinejoin: 'round' as const } : { stroke: 'none' }
  if (kind === 'ellipse') return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><ellipse cx="50" cy="50" rx="46" ry="46" fill={fill} {...outline} /></svg>
  if (kind === 'triangle') return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="50,4 96,94 4,94" fill={fill} {...outline} /></svg>
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect x="4" y="4" width="92" height="92" rx="3" fill={fill} {...outline} /></svg>
}