// Shared deterministic 2D canvas drawing helpers for Kona language trip dioramas.
window.TripArtHelpers = (() => {
  function mulberry32(seed) {
    let a = seed >>> 0
    return function () {
      a |= 0
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  function makeCanvas(w, h, scale = 2) {
    const c = document.createElement('canvas')
    c.width = w * scale
    c.height = h * scale
    const ctx = c.getContext('2d')
    ctx.scale(scale, scale)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    return { c, ctx }
  }

  function drawFoliageCloud(ctx, cx, cy, rx, ry, colors, count, rng, opts = {}) {
    const { flatBottom = false, needle = false } = opts
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2
      const r = Math.sqrt(rng())
      let x = cx + Math.cos(a) * rx * r
      let y = cy + Math.sin(a) * ry * r
      if (flatBottom && y > cy + ry * 0.45) y = cy + ry * 0.45 - rng() * ry * 0.25
      const light =
        0.5 -
        ((y - cy) / (ry * 2.1)) * 0.72 -
        ((x - cx) / (rx * 2.4)) * 0.28 +
        (rng() - 0.5) * 0.22
      const idx = Math.max(0, Math.min(colors.length - 1, Math.floor(light * colors.length)))
      ctx.fillStyle = colors[idx]
      const pr = (needle ? 1.35 : 1.65) + rng() * (needle ? 2.1 : 2.5)
      ctx.beginPath()
      if (needle) ctx.ellipse(x, y, pr * 1.38, pr * 0.72, (rng() - 0.5) * 0.45, 0, Math.PI * 2)
      else ctx.arc(x, y, pr, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  function applyBottomFade(ctx, w, h, yStart, yEnd, maxAlpha = 0.84) {
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    const g = ctx.createLinearGradient(0, yStart, 0, yEnd)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, 'rgba(0,0,0,' + maxAlpha + ')')
    ctx.fillStyle = g
    ctx.fillRect(0, yStart, w, yEnd - yStart + 4)
    ctx.restore()
  }

  function evalSmoothRidge(peaks, x) {
    if (x <= peaks[0][0]) return peaks[0][1]
    if (x >= peaks[peaks.length - 1][0]) return peaks[peaks.length - 1][1]
    for (let i = 0; i < peaks.length - 1; i++) {
      const [x0, y0] = peaks[i]
      const [x1, y1] = peaks[i + 1]
      if (x >= x0 && x <= x1) {
        const t = (x - x0) / (x1 - x0)
        const mu = (1 - Math.cos(t * Math.PI)) * 0.5
        return y0 + (y1 - y0) * mu
      }
    }
    return peaks[peaks.length - 1][1]
  }

  return { mulberry32, makeCanvas, drawFoliageCloud, applyBottomFade, evalSmoothRidge }
})()
