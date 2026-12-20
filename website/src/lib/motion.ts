/**
 * Remotion-inspired deterministic spring & timeline interpolation engine
 * for 60fps Vue 3 compositions and scroll choreography.
 */

export interface SpringConfig {
  damping?: number
  stiffness?: number
  mass?: number
  overshootClamping?: boolean
}

export interface SpringOptions {
  frame: number
  fps?: number
  delay?: number
  config?: SpringConfig
}

/**
 * Analytical damped harmonic oscillator matching Remotion's `spring()` math.
 * Returns a smooth spring value starting at 0 and settling at 1.
 */
export function spring({
  frame,
  fps = 60,
  delay = 0,
  config = {},
}: SpringOptions): number {
  const f = frame - delay
  if (f <= 0) return 0

  const damping = config.damping ?? 18
  const stiffness = config.stiffness ?? 180
  const mass = config.mass ?? 1
  const t = f / fps

  const w0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))

  let value: number
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta)
    const env = Math.exp(-zeta * w0 * t)
    value = 1 - env * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t))
  } else if (zeta === 1) {
    const env = Math.exp(-w0 * t)
    value = 1 - env * (1 + w0 * t)
  } else {
    const s = Math.sqrt(zeta * zeta - 1)
    const r1 = -w0 * (zeta - s)
    const r2 = -w0 * (zeta + s)
    const c1 = r2 / (r2 - r1)
    const c2 = -r1 / (r2 - r1)
    value = 1 - (c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t))
  }

  if (config.overshootClamping) {
    return Math.min(1, Math.max(0, value))
  }
  return value
}

export type EasingFn = (t: number) => number

export const Easing = {
  linear: (t: number) => t,
  easeOutCubic: (t: number) => 1 - (1 - t) ** 3,
  easeInOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  easeOutExpo: (t: number) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
  easeOutBack: (t: number) => {
    const c1 = 1.70158
    const c3 = c1 + 1
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
  },
} as const

export interface InterpolateOptions {
  extrapolateLeft?: 'clamp' | 'extend'
  extrapolateRight?: 'clamp' | 'extend'
  easing?: EasingFn
}

/**
 * Remotion-style piecewise linear/eased value interpolation across keyframe ranges.
 */
export function interpolate(
  input: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  options: InterpolateOptions = {},
): number {
  const {
    extrapolateLeft = 'clamp',
    extrapolateRight = 'clamp',
    easing = Easing.linear,
  } = options

  const n = inputRange.length
  if (n < 2 || n !== outputRange.length) {
    return outputRange[0] ?? 0
  }

  if (input <= inputRange[0]!) {
    if (extrapolateLeft === 'clamp') return outputRange[0]!
  }
  if (input >= inputRange[n - 1]!) {
    if (extrapolateRight === 'clamp') return outputRange[n - 1]!
  }

  let seg = 0
  for (let i = 0; i < n - 1; i++) {
    if (input >= inputRange[i]! && input <= inputRange[i + 1]!) {
      seg = i
      break
    }
    if (input > inputRange[i + 1]!) {
      seg = i
    }
  }

  const inMin = inputRange[seg]!
  const inMax = inputRange[seg + 1]!
  const outMin = outputRange[seg]!
  const outMax = outputRange[seg + 1]!

  if (inMax === inMin) return outMax
  let progress = (input - inMin) / (inMax - inMin)
  if (extrapolateLeft === 'clamp' && progress < 0) progress = 0
  if (extrapolateRight === 'clamp' && progress > 1) progress = 1

  const eased = progress >= 0 && progress <= 1 ? easing(progress) : progress
  return outMin + eased * (outMax - outMin)
}

/**
 * Continuous scroll-progress engine (Apple product page style).
 * Computes normalized 0→1 progress as each `[data-scroll-fx]` element travels
 * across the viewport and writes `--sp` (0..1) and `--sp-center` (-1..1) CSS
 * custom properties inside a single requestAnimationFrame loop.
 */
export function setupScrollChoreography(root: HTMLElement): () => void {
  const els = Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-fx]'))
  if (!els.length) return () => {}

  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (reduced) {
    els.forEach((el) => {
      el.style.setProperty('--sp', '1')
      el.style.setProperty('--sp-center', '0')
    })
    return () => {}
  }

  let raf = 0
  let dirty = true

  const update = () => {
    raf = 0
    if (!dirty) return
    dirty = false

    const vh = window.innerHeight || 900
    for (const el of els) {
      const r = el.getBoundingClientRect()
      // 0 when top hits bottom of viewport, 1 when element settles at 22% from top
      const raw = (vh - r.top) / (vh * 0.78)
      const sp = Math.max(0, Math.min(1, raw))
      // -1 below center, 0 centered in viewport, +1 above center
      const centerDist = ((r.top + r.height * 0.5) - vh * 0.5) / (vh * 0.65)
      const spCenter = Math.max(-1, Math.min(1, centerDist))

      el.style.setProperty('--sp', sp.toFixed(4))
      el.style.setProperty('--sp-center', spCenter.toFixed(4))
    }
  }

  const schedule = () => {
    dirty = true
    if (!raf) raf = requestAnimationFrame(update)
  }

  schedule()
  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('resize', schedule, { passive: true })

  return () => {
    if (raf) cancelAnimationFrame(raf)
    window.removeEventListener('scroll', schedule)
    window.removeEventListener('resize', schedule)
  }
}

/**
 * Lightweight IntersectionObserver helper that marks `[data-reveal]` elements
 * visible with staggered spring reveals while staying safe for SSR & reduced motion.
 */
export function setupScrollReveals(root: HTMLElement): () => void {
  const els = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'))
  if (!els.length) return () => {}

  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (reduced || typeof IntersectionObserver === 'undefined') {
    els.forEach((el) => el.setAttribute('data-revealed', 'true'))
    return () => {}
  }

  const revealInView = () => {
    const vh = window.innerHeight || 900
    els.forEach((el) => {
      if (el.getAttribute('data-revealed') === 'true') return
      const rect = el.getBoundingClientRect()
      if (rect.top <= vh * 0.94) {
        el.setAttribute('data-revealed', 'true')
      }
    })
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.setAttribute('data-revealed', 'true')
          io.unobserve(entry.target)
        }
      }
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.04 },
  )

  els.forEach((el) => io.observe(el))
  revealInView()
  window.addEventListener('scroll', revealInView, { passive: true })

  return () => {
    io.disconnect()
    window.removeEventListener('scroll', revealInView)
  }
}
