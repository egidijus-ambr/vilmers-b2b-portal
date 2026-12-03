/**
 * Geometry shared by CORNERDIAGL / CORNERDIAGR (Konva). Left-handed frame: backrest corner at the
 * TOP-LEFT, the optional cut on the front (bottom-right) corner; CORNERDIAGR mirrors x -> W - x.
 *
 * Outline (CORNERCUTL semantics): (0,0) (W,0) (W,c) (c,h) (0,h) with c = clamp(corner_part_length ?? W, bw, min(W,h)),
 * so the default is the uncut rectangle.
 *
 * Backrest: a true rectangle rotated 45 degrees, square ends perpendicular to the diagonal, thickness bw, long side
 * `length`. Its OUTER long edge faces the back corner and is the hypotenuse of the frame triangle (0,0) (a,0) (0,a) with
 * a = length / sqrt2; its two outer corners sit on the top edge, P1 = (a, 0), and on the left edge, P4 = (0, a). The strip
 * is centred on the corner bisector; the inner long edge is bw further along the bisector (k = bw / sqrt2 on each axis):
 *   P1 (a, 0)  P2 (a + k, k)  P3 (k, a + k)  P4 (0, a)
 * `length` defaults to min(W,h) / sqrt2 (a = min(W,h) / 2: the outer corners sit mid-edge on a square module) and is clamped
 * to sqrt2 * (min(W,h) - k) so the rectangle stays inside the module. The triangle behind the strip is frame only.
 */
export interface Pt {
  x: number
  y: number
}

export interface DiagStrip {
  a: number
  k: number
  /** long side actually used (after default and clamp) */
  length: number
  P1: Pt
  P2: Pt
  P3: Pt
  P4: Pt
  /** unit vector pointing from the backrest into the seat */
  seat: Pt
}

export interface DiagGeometry {
  /** corner cut distance c (outline) */
  c: number
  strip: DiagStrip | null
}

const S = Math.SQRT1_2

export const diagGeometryL = (
  W: number,
  h: number,
  bw: number,
  cornerPartLength?: number | null,
  backrestLength?: number | null
): DiagGeometry => {
  const m = Math.min(W, h)
  const c = Math.min(Math.max(cornerPartLength ?? W, bw), m)
  const k = bw * S
  let strip: DiagStrip | null = null
  if (W > 0 && h > 0 && bw > 0 && k < m) {
    const maxLen = Math.SQRT2 * (m - k)
    const length = Math.min(Math.max(backrestLength ?? m * S, 0), maxLen)
    const a = length * S
    if (a > 0) {
      strip = {
        a,
        k,
        length,
        P1: { x: a, y: 0 },
        P2: { x: a + k, y: k },
        P3: { x: k, y: a + k },
        P4: { x: 0, y: a },
        seat: { x: S, y: S },
      }
    }
  }
  return { c, strip }
}

/** Pillow centres along the strip's inner edge, pushed into the seat. 1-3 supported. */
export const diagPillowsL = (s: DiagStrip, n: number, size: number) => {
  if (!(n >= 1 && n <= 3)) return []
  const off = size * 0.25
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n
    return {
      x: s.P3.x + (s.P2.x - s.P3.x) * t + s.seat.x * off,
      y: s.P3.y + (s.P2.y - s.P3.y) * t + s.seat.y * off,
      rotation: -45,
    }
  })
}

/**
 * Shadow line: the inner edge shifted `shift` into the seat, shortened by `inset` at both ends (so the band stays within the strip's
 * ends) and kept 2 units inside the right and bottom edges.
 */
export const diagShadowL = (s: DiagStrip, shift: number, W: number, h: number, inset = 0): [Pt, Pt] | null => {
  const x3 = s.P3.x + s.seat.x * shift
  const y3 = s.P3.y + s.seat.y * shift
  const x2 = s.P2.x + s.seat.x * shift
  const y2 = s.P2.y + s.seat.y * shift
  const ti = s.length > 0 ? Math.min(0.5, inset / s.length) : 0
  const tMax = Math.min(1 - ti, x2 === x3 ? 1 : (W - 2 - x3) / (x2 - x3))
  const tMin = Math.max(ti, y3 === y2 ? 0 : (y3 - (h - 2)) / (y3 - y2))
  if (tMax <= tMin) return null
  const at = (t: number): Pt => ({ x: x3 + (x2 - x3) * t, y: y3 + (y2 - y3) * t })
  return [at(tMin), at(tMax)]
}

/**
 * Backrest-type icon placement (left-handed frame): the centre of the strip (on the bisector, midway across its thickness) and the
 * rotation that lays the icons' x axis ALONG the strip (-45 degrees; the R twin mirrors to +45). `maxHeight` scales the icon pair so
 * it fits the strip: its footprint is ~13 x k tall (k = maxHeight / 20), so the thickness caps it, and a pair side by side is ~32 x k
 * long, so the strip length caps it too. null when the strip is too small for a legible icon (< 6).
 */
export const diagIconL = (s: DiagStrip, both: boolean): { x: number; y: number; rotation: number; maxHeight: number } | null => {
  const thickness = s.k * Math.SQRT2
  const fitThickness = thickness * 1.3
  const fitLength = (s.length * 0.9 * 20) / (both ? 32 : 16)
  const maxHeight = Math.min(20, fitThickness, fitLength)
  if (!(maxHeight >= 6)) return null
  const c = (s.a + s.k) / 2
  return { x: c, y: c, rotation: -45, maxHeight }
}
