// High-detail diorama renderers for English (NYC) and Korean (Seoul).
window.TripArtRenderers = window.TripArtRenderers || {}

;(() => {
  const { mulberry32, makeCanvas, drawFoliageCloud, applyBottomFade, evalSmoothRidge } = window.TripArtHelpers

  // ==================== ENGLISH (NYC) ====================
  function renderEnBack(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)
    const rng = mulberry32(311)

    // Delicate twilight/daylight metropolitan horizon radiance behind Midtown (fades to 0 well inside canvas edges)
    const aura = ctx.createRadialGradient(268, 66, 6, 268, 66, 64)
    if (dark) {
      aura.addColorStop(0, 'rgba(96,165,250,0.14)')
      aura.addColorStop(0.55, 'rgba(251,191,36,0.06)')
      aura.addColorStop(1, 'rgba(0,0,0,0)')
    } else {
      aura.addColorStop(0, 'rgba(130,180,230,0.12)')
      aura.addColorStop(0.6, 'rgba(251,191,36,0.05)')
      aura.addColorStop(1, 'rgba(255,255,255,0)')
    }
    ctx.fillStyle = aura
    ctx.fillRect(190, 2, 160, 112)

    // ---- Authentic Brooklyn Bridge (left span x=42..158) ----
    ctx.save()
    const t1 = 76
    const t2 = 132
    const deckY = 93
    const cableCol = dark ? 'rgba(203,213,225,0.44)' : 'rgba(92,106,124,0.44)'
    const suspenderCol = dark ? 'rgba(148,163,184,0.24)' : 'rgba(100,116,139,0.22)'

    // Main sweeping suspension catenary cables
    ctx.strokeStyle = cableCol
    ctx.lineWidth = 1.25
    ctx.beginPath()
    ctx.moveTo(40, deckY)
    ctx.quadraticCurveTo(58, 86, t1, 56)
    ctx.quadraticCurveTo((t1 + t2) * 0.5, 92, t2, 56)
    ctx.quadraticCurveTo(150, 86, 166, deckY)
    ctx.stroke()

    // Vertical suspenders + iconic Roebling diagonal stay-cable web!
    ctx.strokeStyle = suspenderCol
    ctx.lineWidth = 0.55
    for (let x = t1 + 4; x < t2; x += 4.2) {
      const f = (x - t1) / (t2 - t1)
      const cy = 56 + 4 * f * (1 - f) * 18
      ctx.beginPath()
      ctx.moveTo(x, cy)
      ctx.lineTo(x, deckY)
      ctx.stroke()
    }
    for (let i = 1; i <= 5; i++) {
      ctx.beginPath()
      ctx.moveTo(t1, 57)
      ctx.lineTo(t1 + i * 5.2, deckY)
      ctx.moveTo(t2, 57)
      ctx.lineTo(t2 - i * 5.2, deckY)
      ctx.moveTo(t1, 57)
      ctx.lineTo(t1 - i * 5.4, deckY)
      ctx.stroke()
    }

    // Steel truss bridge deck + tiny warm string-lights along suspension cable in dark mode
    ctx.fillStyle = dark ? '#475569' : '#7d8a9c'
    ctx.fillRect(42, deckY, 122, 2.4)
    if (dark) {
      ctx.fillStyle = '#fde68a'
      for (let i = 0; i <= 10; i++) {
        const f = i / 10
        const sx = t1 + f * (t2 - t1)
        const sy = 56 + 4 * f * (1 - f) * 18
        ctx.beginPath()
        ctx.arc(sx, sy, 0.75, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Twin Neo-Gothic Granite Masonry Towers with Pointed Arches
    function drawBridgeTower(tx) {
      const w = 13
      const topY = 52
      const g = ctx.createLinearGradient(tx - w * 0.5, 0, tx + w * 0.5, 0)
      g.addColorStop(0, dark ? '#8a95a6' : '#ddd4c5')
      g.addColorStop(0.55, dark ? '#677282' : '#c6bcb0')
      g.addColorStop(1, dark ? '#464f5e' : '#a49a8c')
      ctx.fillStyle = g
      ctx.fillRect(tx - w * 0.5, topY, w, 58)
      // Top stepped granite cornice
      ctx.fillStyle = dark ? '#a1acb8' : '#ece4d7'
      ctx.fillRect(tx - w * 0.5 - 1.1, topY, w + 2.2, 2.5)
      // Twin Gothic pointed arch portals
      for (const off of [-2.8, 2.8]) {
        const ax = tx + off
        ctx.fillStyle = dark ? '#1a2230' : '#f1f5f9'
        ctx.beginPath()
        ctx.moveTo(ax - 1.9, deckY)
        ctx.lineTo(ax - 1.9, 68)
        ctx.quadraticCurveTo(ax - 1.9, 62, ax, 59.5)
        ctx.quadraticCurveTo(ax + 1.9, 62, ax + 1.9, 68)
        ctx.lineTo(ax + 1.9, deckY)
        ctx.closePath()
        ctx.fill()
      }
    }
    drawBridgeTower(t1)
    drawBridgeTower(t2)
    ctx.restore()

    // ---- One World Trade Center chamfered glass spire (cx=353, y=13..110) ----
    const wtcX = 353
    ctx.strokeStyle = dark ? '#cbd5e1' : '#8a99ad'
    ctx.lineWidth = 1.25
    ctx.beginPath()
    ctx.moveTo(wtcX, 13)
    ctx.lineTo(wtcX, 27)
    ctx.stroke()
    if (dark) {
      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.arc(wtcX, 13, 1.3, 0, Math.PI * 2)
      ctx.fill()
    }
    const gL = ctx.createLinearGradient(wtcX - 13, 27, wtcX, 110)
    gL.addColorStop(0, dark ? '#5a7396' : '#d5e2ef')
    gL.addColorStop(1, dark ? '#2a394f' : '#b4c6da')
    ctx.fillStyle = gL
    ctx.beginPath()
    ctx.moveTo(wtcX - 8, 27)
    ctx.lineTo(wtcX, 27)
    ctx.lineTo(wtcX, 110)
    ctx.lineTo(wtcX - 13, 110)
    ctx.closePath()
    ctx.fill()

    const gR = ctx.createLinearGradient(wtcX, 27, wtcX + 13, 110)
    gR.addColorStop(0, dark ? '#384b66' : '#b2c4d8')
    gR.addColorStop(1, dark ? '#1f2b3d' : '#96abc2')
    ctx.fillStyle = gR
    ctx.beginPath()
    ctx.moveTo(wtcX, 27)
    ctx.lineTo(wtcX + 8, 27)
    ctx.lineTo(wtcX + 13, 110)
    ctx.lineTo(wtcX, 110)
    ctx.closePath()
    ctx.fill()

    // Chamfer triangle highlight on WTC
    ctx.fillStyle = dark ? 'rgba(186,230,253,0.14)' : 'rgba(255,255,255,0.42)'
    ctx.beginPath()
    ctx.moveTo(wtcX, 27)
    ctx.lineTo(wtcX - 11, 110)
    ctx.lineTo(wtcX + 11, 110)
    ctx.closePath()
    ctx.fill()

    // Distant Midtown glass curtain-wall towers
    const bgTowers = [
      { x: 184, y: 50, w: 22, h: 60 },
      { x: 209, y: 36, w: 24, h: 74 },
      { x: 274, y: 42, w: 24, h: 68 },
      { x: 326, y: 46, w: 18, h: 64 },
      { x: 364, y: 56, w: 14, h: 54 },
    ]
    for (const t of bgTowers) {
      const tg = ctx.createLinearGradient(t.x, t.y, t.x + t.w, t.y + t.h)
      tg.addColorStop(0, dark ? '#374760' : '#ced9e6')
      tg.addColorStop(1, dark ? '#1f2938' : '#e4ecf4')
      ctx.fillStyle = tg
      ctx.fillRect(t.x, t.y, t.w, t.h)
      ctx.strokeStyle = dark ? 'rgba(148,175,212,0.15)' : 'rgba(255,255,255,0.46)'
      ctx.lineWidth = 0.55
      for (let wx = t.x + 3.5; wx < t.x + t.w - 1; wx += 4) {
        ctx.beginPath()
        ctx.moveTo(wx, t.y + 2)
        ctx.lineTo(wx, t.y + t.h)
        ctx.stroke()
      }
      for (let wy = t.y + 4; wy < t.y + t.h; wy += 4.5) {
        ctx.beginPath()
        ctx.moveTo(t.x + 1, wy)
        ctx.lineTo(t.x + t.w - 1, wy)
        ctx.stroke()
      }
      if (dark) {
        for (let wy = t.y + 5; wy < t.y + t.h - 14; wy += 4.5) {
          for (let wx = t.x + 2; wx < t.x + t.w - 3; wx += 4) {
            if (rng() > 0.76) {
              ctx.fillStyle = rng() > 0.42 ? 'rgba(253,224,141,0.58)' : 'rgba(147,197,253,0.44)'
              ctx.fillRect(wx, wy, 2.1, 1.9)
            }
          }
        }
      }
    }

    applyBottomFade(ctx, 380, 116, 98, 115, 0.45)
    return c.toDataURL('image/webp', 0.94)
  }

  function renderEnFront(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)
    const rng = mulberry32(312)

    // ---- Statue of Liberty (cx=166, y=45..109) ----
    const lx = 166
    const pedG = ctx.createLinearGradient(lx - 11, 0, lx + 11, 0)
    pedG.addColorStop(0, dark ? '#9a9387' : '#e2dace')
    pedG.addColorStop(0.6, dark ? '#756f65' : '#c8beb0')
    pedG.addColorStop(1, dark ? '#4d4942' : '#9c9285')
    ctx.fillStyle = pedG
    ctx.fillRect(lx - 11, 102, 22, 7)
    ctx.fillRect(lx - 8.5, 92, 17, 10.2)
    ctx.fillRect(lx - 9.5, 90.5, 19, 1.9)
    ctx.fillRect(lx - 7, 87.2, 14, 3.6)
    ctx.fillStyle = dark ? '#38342e' : '#8b8174'
    for (let a = -2; a <= 2; a++) ctx.fillRect(lx + a * 2.8 - 0.7, 93.4, 1.4, 3.2)

    const libG = ctx.createLinearGradient(lx - 5, 60, lx + 5, 87)
    libG.addColorStop(0, '#6dc9ba')
    libG.addColorStop(0.5, '#4da697')
    libG.addColorStop(1, '#2f7267')
    ctx.fillStyle = libG
    ctx.beginPath()
    ctx.moveTo(lx - 4.8, 87.2)
    ctx.quadraticCurveTo(lx - 4.4, 74, lx - 3.2, 65.5)
    ctx.lineTo(lx + 3.2, 65.5)
    ctx.quadraticCurveTo(lx + 4.4, 74, lx + 4.8, 87.2)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#8ee0d1'
    ctx.lineWidth = 0.75
    ctx.beginPath()
    ctx.moveTo(lx - 2.6, 68)
    ctx.quadraticCurveTo(lx, 73, lx + 2.4, 76)
    ctx.moveTo(lx - 3.2, 74)
    ctx.quadraticCurveTo(lx, 79, lx + 3, 83)
    ctx.stroke()
    ctx.fillStyle = '#3f8f82'
    ctx.fillRect(lx + 1.8, 69, 3.2, 5.2)
    ctx.fillStyle = '#58b3a4'
    ctx.beginPath()
    ctx.arc(lx, 62.2, 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#8ce0d2'
    ctx.lineWidth = 0.75
    for (let i = -3; i <= 3; i++) {
      const ang = -Math.PI / 2 + i * 0.34
      ctx.beginPath()
      ctx.moveTo(lx + Math.cos(ang) * 2.3, 62 + Math.sin(ang) * 2.3)
      ctx.lineTo(lx + Math.cos(ang) * 4.7, 62 + Math.sin(ang) * 4.7)
      ctx.stroke()
    }
    ctx.strokeStyle = '#54b0a1'
    ctx.lineWidth = 2.0
    ctx.beginPath()
    ctx.moveTo(lx - 2.4, 66.2)
    ctx.lineTo(lx - 5.2, 52.8)
    ctx.stroke()
    ctx.fillStyle = '#d99a26'
    ctx.fillRect(lx - 6.8, 51.6, 3.2, 1.8)
    if (dark) {
      const halo = ctx.createRadialGradient(lx - 5.2, 49.5, 0.5, lx - 5.2, 49.5, 7.2)
      halo.addColorStop(0, 'rgba(251,191,36,0.9)')
      halo.addColorStop(1, 'rgba(251,191,36,0)')
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(lx - 5.2, 49.5, 7.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#fbbf24'
    ctx.beginPath()
    ctx.moveTo(lx - 5.2, 46.8)
    ctx.quadraticCurveTo(lx - 3.6, 49.5, lx - 5.2, 51.6)
    ctx.quadraticCurveTo(lx - 6.8, 49.5, lx - 5.2, 46.8)
    ctx.fill()

    // ---- Empire State Building (cx=253, y=5..109) ----
    const ex = 253
    ctx.strokeStyle = dark ? '#cbd5e1' : '#7b899c'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(ex, 12)
    ctx.lineTo(ex, 21.5)
    ctx.stroke()
    ctx.lineWidth = 0.95
    ctx.beginPath()
    ctx.moveTo(ex, 5.5)
    ctx.lineTo(ex, 12.5)
    ctx.stroke()
    ctx.fillStyle = '#ef4444'
    ctx.beginPath()
    ctx.arc(ex, 5.5, 1.25, 0, Math.PI * 2)
    ctx.fill()

    const esbSections = [
      { y: 21, w: 3.4, h: 6.5, metal: true },
      { y: 27.2, w: 7.4, h: 9.5, metal: false },
      { y: 36.5, w: 12.5, h: 14.5, metal: false },
      { y: 50.8, w: 17.8, h: 58.2, metal: false },
    ]
    for (const s of esbSections) {
      const g = ctx.createLinearGradient(ex - s.w, 0, ex + s.w, 0)
      if (s.metal) {
        g.addColorStop(0, dark ? '#a5b8cf' : '#e6ecf5')
        g.addColorStop(0.55, dark ? '#6c7e96' : '#bcc7d6')
        g.addColorStop(1, dark ? '#3e4c61' : '#8d9bae')
      } else if (dark) {
        g.addColorStop(0, '#6a7a94')
        g.addColorStop(0.52, '#4d5c74')
        g.addColorStop(1, '#2b3547')
      } else {
        g.addColorStop(0, '#dfe5ee')
        g.addColorStop(0.52, '#bcc6d4')
        g.addColorStop(1, '#8c98aa')
      }
      ctx.fillStyle = g
      ctx.fillRect(ex - s.w, s.y, s.w * 2, s.h)
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.78)'
      ctx.fillRect(ex - s.w, s.y, s.w * 2, 0.9)
    }

    for (let col = -5; col <= 5; col++) {
      const wx = ex + col * 3.1 - 0.85
      const minY = Math.abs(col) <= 1 ? 28.5 : Math.abs(col) <= 3 ? 38 : 52.5
      ctx.fillStyle = dark ? '#1c2433' : '#6c798c'
      ctx.fillRect(wx, minY, 1.7, 107 - minY)
      for (let wy = minY + 1; wy < 94; wy += 3.2) {
        ctx.fillStyle = dark
          ? rng() > 0.54
            ? rng() > 0.3
              ? '#fde08d'
              : '#fff4cc'
            : '#232d3f'
          : rng() > 0.5
            ? '#edf2f7'
            : '#8fa0b5'
        ctx.fillRect(wx + 0.15, wy, 1.4, 1.9)
      }
    }
    if (dark) {
      const up = ctx.createLinearGradient(ex, 19, ex, 39)
      up.addColorStop(0, 'rgba(254,243,199,0.42)')
      up.addColorStop(1, 'rgba(254,243,199,0)')
      ctx.fillStyle = up
      ctx.fillRect(ex - 9.5, 19, 19, 20)
    }

    // ---- Iconic Chrysler Building (cx=312, y=9..109) ----
    const chx = 312
    ctx.strokeStyle = dark ? '#e2e8f0' : '#94a3b8'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(chx, 9.5)
    ctx.lineTo(chx, 22)
    ctx.stroke()

    const arches = [
      { y: 21.5, w: 4.5, h: 4.5 },
      { y: 25.0, w: 7.2, h: 5.5 },
      { y: 29.2, w: 9.8, h: 6.2 },
      { y: 34.0, w: 12.2, h: 6.8 },
      { y: 39.2, w: 14.5, h: 7.2 },
    ]
    for (let i = 0; i < arches.length; i++) {
      const a = arches[i]
      const ag = ctx.createLinearGradient(chx - a.w, a.y, chx + a.w, a.y + a.h)
      ag.addColorStop(0, dark ? '#d2dce8' : '#f4f7fb')
      ag.addColorStop(0.52, dark ? '#8d9cb0' : '#cbd5e1')
      ag.addColorStop(1, dark ? '#475569' : '#8b99ab')
      ctx.fillStyle = ag
      ctx.beginPath()
      ctx.moveTo(chx - a.w, a.y + a.h)
      ctx.quadraticCurveTo(chx, a.y - a.h * 0.45, chx + a.w, a.y + a.h)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.92)'
      ctx.lineWidth = 0.65
      ctx.stroke()
      const winCount = 3 + i
      for (let k = 0; k < winCount; k++) {
        const f = (k + 0.5) / winCount - 0.5
        const wx = chx + f * a.w * 1.55
        const wy = a.y + a.h - 2.3 + Math.abs(f) * 2.2
        ctx.fillStyle = dark ? '#fde08d' : '#475569'
        ctx.beginPath()
        ctx.moveTo(wx, wy - 1.4)
        ctx.lineTo(wx + 0.9, wy + 0.5)
        ctx.lineTo(wx - 0.9, wy + 0.5)
        ctx.closePath()
        ctx.fill()
      }
    }

    const cg = ctx.createLinearGradient(chx - 15, 0, chx + 15, 0)
    cg.addColorStop(0, dark ? '#64748b' : '#d6dde8')
    cg.addColorStop(0.55, dark ? '#475569' : '#b7c2d0')
    cg.addColorStop(1, dark ? '#293446' : '#8c98a8')
    ctx.fillStyle = cg
    ctx.fillRect(chx - 15, 45.8, 30, 63.2)
    for (let wy = 48.5; wy < 94; wy += 3.6) {
      for (let wx = chx - 12.5; wx <= chx + 10.5; wx += 4.2) {
        ctx.fillStyle = dark
          ? rng() > 0.52
            ? '#fde08d'
            : '#1e2736'
          : rng() > 0.45
            ? '#f8fafc'
            : '#64748b'
        ctx.fillRect(wx, wy, 2.2, 2.1)
      }
    }

    // ---- Refined Flatiron-style Limestone Facade & Warm Manhattan Townhouses (replaces boxy bricks) ----
    const townhomes = [
      { x: 196, y: 86, w: 16, h: 23, col1: '#d8cfc0', col2: '#b8ad9c', trim: '#f2ece2' },
      { x: 212, y: 89, w: 17, h: 20, col1: '#b9694f', col2: '#8f4a36', trim: '#d8c9b8' },
      { x: 274, y: 90, w: 22, h: 19, col1: '#c8b89f', col2: '#a4947b', trim: '#ebe3d5' },
      { x: 330, y: 85, w: 20, h: 24, col1: '#ad5a45', col2: '#823f2e', trim: '#d9cbb8' },
      { x: 350, y: 89, w: 18, h: 20, col1: '#cbbba3', col2: '#a4937b', trim: '#eee6d8' },
    ]
    for (const b of townhomes) {
      const bg = ctx.createLinearGradient(b.x, 0, b.x + b.w, 0)
      bg.addColorStop(0, dark ? b.col2 : b.col1)
      bg.addColorStop(1, dark ? '#352e2a' : b.col2)
      ctx.fillStyle = bg
      ctx.fillRect(b.x, b.y, b.w, b.h)
      // Classical projecting cornice + ground rustication
      ctx.fillStyle = dark ? '#564d46' : b.trim
      ctx.fillRect(b.x - 0.8, b.y - 1.5, b.w + 1.6, 1.8)
      ctx.fillStyle = 'rgba(0,0,0,0.2)'
      ctx.fillRect(b.x, b.y + 0.3, b.w, 1.1)
      // Delicate arched/framed windows
      const cols = Math.max(2, Math.floor((b.w - 4) / 5.4))
      const step = (b.w - 4) / cols
      for (let wy = b.y + 3.6; wy < b.y + b.h - 4; wy += 6.4) {
        for (let ci = 0; ci < cols; ci++) {
          const wx = b.x + 2.4 + ci * step
          ctx.fillStyle = dark ? (rng() > 0.32 ? '#fde08d' : '#24201f') : '#4e5d70'
          ctx.fillRect(wx, wy, 2.4, 3.8)
          ctx.fillStyle = dark ? '#82776b' : b.trim
          ctx.fillRect(wx - 0.3, wy - 0.6, 3.0, 0.6)
        }
      }
    }

    // Lush Central Park oak & autumn gold foliage softening the base
    const parkCols = dark
      ? ['#193524', '#244b34', '#316345', '#427c58']
      : ['#2a583a', '#39724d', '#4c8c62', '#68aa7c']
    const autumnCols = dark
      ? ['#945b1b', '#ba7724', '#de9b36']
      : ['#c47e24', '#e09b32', '#f5be4f']
    drawFoliageCloud(ctx, 188, 104, 14, 8.5, parkCols, 75, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 232, 104, 12, 7.5, parkCols, 65, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 297, 104, 11, 7, autumnCols, 55, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 369, 103, 12, 8, parkCols, 65, rng, { flatBottom: true })

    return c.toDataURL('image/webp', 0.94)
  }

  // ==================== KOREAN (SEOUL) ====================
  function renderKoBack(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)

    // Delicate twilight/autumn sky radiance behind Namsan & Lotte World Tower (fades cleanly to 0 before edges)
    const aura = ctx.createRadialGradient(284, 68, 6, 284, 68, 62)
    if (dark) {
      aura.addColorStop(0, 'rgba(56,189,248,0.14)')
      aura.addColorStop(0.55, 'rgba(245,158,11,0.06)')
      aura.addColorStop(1, 'rgba(0,0,0,0)')
    } else {
      aura.addColorStop(0, 'rgba(135,190,235,0.13)')
      aura.addColorStop(0.6, 'rgba(245,188,92,0.06)')
      aura.addColorStop(1, 'rgba(255,255,255,0)')
    }
    ctx.fillStyle = aura
    ctx.fillRect(210, 4, 150, 110)

    // Distant misty Bukhansan granite ridge behind Gyeongbokgung (authentic Seoul geography!)
    const bukhanPeaks = [
      [54, 110], [88, 80], [116, 62], [148, 46], [176, 56], [208, 42], [244, 64], [280, 88],
    ]
    const bp = new Path2D()
    bp.moveTo(54, 112)
    for (let x = 54; x <= 280; x += 2) bp.lineTo(x, evalSmoothRidge(bukhanPeaks, x))
    bp.lineTo(280, 112)
    bp.closePath()
    ctx.save()
    ctx.clip(bp)
    const bg = ctx.createLinearGradient(0, 42, 0, 110)
    bg.addColorStop(0, dark ? 'rgba(72,96,128,0.48)' : 'rgba(134,158,184,0.42)')
    bg.addColorStop(0.65, dark ? 'rgba(40,56,78,0.24)' : 'rgba(186,204,222,0.20)')
    bg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = bg
    ctx.fillRect(50, 40, 234, 74)
    ctx.restore()

    // Graceful distant Han River Arch Bridge silhouette (left x=52..136)
    ctx.save()
    ctx.strokeStyle = dark ? 'rgba(148,184,224,0.34)' : 'rgba(104,132,164,0.36)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(52, 102)
    ctx.quadraticCurveTo(92, 81, 132, 102)
    ctx.stroke()
    ctx.lineWidth = 0.55
    for (let x = 62; x <= 122; x += 7.5) {
      const f = (x - 52) / 80
      const ay = 102 - 4 * f * (1 - f) * 10.5
      ctx.beginPath()
      ctx.moveTo(x, ay)
      ctx.lineTo(x, 103)
      ctx.stroke()
    }
    ctx.fillStyle = dark ? 'rgba(100,130,168,0.42)' : 'rgba(120,144,172,0.38)'
    ctx.fillRect(48, 102, 86, 1.8)
    // Subtle Banpo rainbow moonlight glow dots along the bridge deck in dark mode
    if (dark) {
      const rainbow = ['#38bdf8', '#818cf8', '#f472b6', '#fbbf24', '#34d399']
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = rainbow[i % rainbow.length]
        ctx.globalAlpha = 0.65
        ctx.fillRect(58 + i * 7.2, 103.8, 3.2, 1.2)
      }
      ctx.globalAlpha = 1
    }
    ctx.restore()

    // ---- Authentic Lotte World Tower (convex tapered silver-glass megatall with V-split crown, cx=351) ----
    const lcx = 351
    const lottePath = new Path2D()
    lottePath.moveTo(lcx - 10.8, 109)
    lottePath.quadraticCurveTo(lcx - 8.6, 56, lcx - 3.3, 13.5)
    lottePath.lineTo(lcx - 1.2, 13)
    lottePath.lineTo(lcx, 18)
    lottePath.lineTo(lcx + 1.4, 13)
    lottePath.lineTo(lcx + 3.3, 13.5)
    lottePath.quadraticCurveTo(lcx + 8.6, 56, lcx + 10.8, 109)
    lottePath.closePath()

    ctx.save()
    ctx.clip(lottePath)
    const lg = ctx.createLinearGradient(lcx - 11, 13, lcx + 11, 108)
    lg.addColorStop(0, dark ? '#647fa3' : '#e4ecf5')
    lg.addColorStop(0.5, dark ? '#3c506e' : '#c3d2e3')
    lg.addColorStop(1, dark ? '#202c3f' : '#96abc2')
    ctx.fillStyle = lg
    ctx.fillRect(lcx - 12, 12, 24, 98)
    // Diagonal sunlight sheen
    ctx.fillStyle = dark ? 'rgba(186,230,253,0.16)' : 'rgba(255,255,255,0.42)'
    ctx.beginPath()
    ctx.moveTo(lcx - 3.3, 13.5)
    ctx.lineTo(lcx, 18)
    ctx.lineTo(lcx - 2, 109)
    ctx.lineTo(lcx - 10.8, 109)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = dark ? 'rgba(186,230,253,0.18)' : 'rgba(255,255,255,0.52)'
    ctx.lineWidth = 0.55
    for (let y = 20; y < 106; y += 4.0) {
      ctx.beginPath()
      ctx.moveTo(lcx - 11, y)
      ctx.lineTo(lcx + 11, y)
      ctx.stroke()
    }
    // Signature vertical central glass slot (glows subtly at night)
    ctx.strokeStyle = dark ? 'rgba(253,224,141,0.58)' : 'rgba(94,116,144,0.34)'
    ctx.lineWidth = 0.85
    ctx.beginPath()
    ctx.moveTo(lcx, 18)
    ctx.lineTo(lcx, 108)
    ctx.stroke()
    ctx.restore()

    // ---- Smooth Layered Forested Namsan Mountain (replaces busy noisy dots with painterly multi-tier ridges) ----
    const namsanOuter = new Path2D()
    namsanOuter.moveTo(162, 111)
    namsanOuter.bezierCurveTo(208, 78, 250, 61, 290, 61)
    namsanOuter.bezierCurveTo(328, 61, 356, 79, 380, 101)
    namsanOuter.lineTo(380, 112)
    namsanOuter.closePath()

    ctx.save()
    ctx.clip(namsanOuter)
    const ng = ctx.createLinearGradient(255, 58, 305, 112)
    if (dark) {
      ng.addColorStop(0, '#3e6656')
      ng.addColorStop(0.58, '#264239')
      ng.addColorStop(1, '#162723')
    } else {
      ng.addColorStop(0, '#6a9b7f')
      ng.addColorStop(0.55, '#89b49a')
      ng.addColorStop(1, '#c3d8ca')
    }
    ctx.fillStyle = ng
    ctx.fillRect(160, 58, 222, 56)

    // Smooth sunlit upper ridge glow + deeper mid-slope forest terrace
    const midSlope = new Path2D()
    midSlope.moveTo(192, 112)
    midSlope.bezierCurveTo(234, 86, 276, 75, 318, 82)
    midSlope.bezierCurveTo(348, 87, 366, 98, 380, 108)
    midSlope.lineTo(380, 112)
    midSlope.closePath()
    ctx.fillStyle = dark ? 'rgba(20,38,32,0.52)' : 'rgba(54,96,72,0.28)'
    ctx.fill(midSlope)

    // Winding stone Seoul City Wall (汉阳都城城郭) with delicate crenellations & warm night lights
    ctx.strokeStyle = dark ? 'rgba(196,204,218,0.44)' : 'rgba(244,238,228,0.82)'
    ctx.lineWidth = 2.1
    ctx.beginPath()
    ctx.moveTo(212, 95)
    ctx.quadraticCurveTo(258, 79, 304, 83)
    ctx.quadraticCurveTo(338, 87, 364, 102)
    ctx.stroke()
    if (dark) {
      ctx.strokeStyle = 'rgba(253,224,141,0.52)'
      ctx.lineWidth = 0.9
      ctx.stroke()
    }

    // Soft tree crown silhouettes along summit & mid-terrace (clean, painterly, not noisy)
    const softCanopy = dark ? 'rgba(22,42,36,0.46)' : 'rgba(46,88,65,0.22)'
    ctx.fillStyle = softCanopy
    for (const [cx, cy, r] of [
      [226, 96, 11], [244, 92, 12], [266, 89, 13], [290, 91, 14], [316, 93, 13], [340, 97, 12],
    ]) {
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()

    applyBottomFade(ctx, 380, 116, 102, 114, 0.35)
    return c.toDataURL('image/webp', 0.94)
  }

  function renderKoFront(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)
    const rng = mulberry32(412)

    // ---- N Seoul Tower on Namsan Summit (cx=288, y=5..66) ----
    const nx = 288
    ctx.strokeStyle = dark ? '#e2e8f0' : '#f1f5f9'
    ctx.lineWidth = 2.0
    ctx.beginPath()
    ctx.moveTo(nx, 15)
    ctx.lineTo(nx, 24)
    ctx.stroke()
    ctx.strokeStyle = '#ef4444'
    ctx.lineWidth = 1.35
    ctx.beginPath()
    ctx.moveTo(nx, 6.5)
    ctx.lineTo(nx, 15.5)
    ctx.stroke()
    ctx.strokeStyle = dark ? '#cbd5e1' : '#94a3b8'
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.moveTo(nx - 2.6, 17)
    ctx.lineTo(nx + 2.6, 17)
    ctx.moveTo(nx - 3.2, 20.5)
    ctx.lineTo(nx + 3.2, 20.5)
    ctx.stroke()
    if (dark) {
      const bg = ctx.createRadialGradient(nx, 6.2, 0.4, nx, 6.2, 5.8)
      bg.addColorStop(0, 'rgba(239,68,68,0.92)')
      bg.addColorStop(1, 'rgba(239,68,68,0)')
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.arc(nx, 6.2, 5.8, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#ef4444'
    ctx.beginPath()
    ctx.arc(nx, 6.2, 1.45, 0, Math.PI * 2)
    ctx.fill()

    const shaftG = ctx.createLinearGradient(nx - 4, 0, nx + 4, 0)
    shaftG.addColorStop(0, dark ? '#e2e8f0' : '#ffffff')
    shaftG.addColorStop(0.55, dark ? '#a6b3c4' : '#d5dde8')
    shaftG.addColorStop(1, dark ? '#5c6b7e' : '#9aa7b8')
    ctx.fillStyle = shaftG
    ctx.beginPath()
    ctx.moveTo(nx - 3.2, 37)
    ctx.lineTo(nx + 3.2, 37)
    ctx.lineTo(nx + 4.1, 64.5)
    ctx.lineTo(nx - 4.1, 64.5)
    ctx.closePath()
    ctx.fill()

    const podG = ctx.createLinearGradient(nx - 11.5, 0, nx + 11.5, 0)
    podG.addColorStop(0, dark ? '#e5ecf5' : '#ffffff')
    podG.addColorStop(0.55, dark ? '#a8b5c6' : '#d6dee8')
    podG.addColorStop(1, dark ? '#5b6a7e' : '#98a6b8')
    ctx.fillStyle = podG
    ctx.fillRect(nx - 7.8, 24, 15.6, 4.2)
    ctx.beginPath()
    ctx.roundRect(nx - 11.5, 28, 23, 9.2, 1.8)
    ctx.fill()
    ctx.fillStyle = dark ? '#1c2638' : '#3b4a61'
    ctx.fillRect(nx - 10.4, 29.8, 20.8, 3.0)
    if (dark) {
      ctx.fillStyle = '#fde68a'
      for (let x = nx - 9; x <= nx + 7.5; x += 3.2) ctx.fillRect(x, 30.4, 1.7, 1.8)
      ctx.shadowColor = '#38bdf8'
      ctx.shadowBlur = 6
    }
    ctx.fillStyle = '#38bdf8'
    ctx.fillRect(nx - 10.8, 34.4, 21.6, 1.9)
    ctx.shadowBlur = 0

    ctx.fillStyle = podG
    ctx.fillRect(nx - 14.5, 61.5, 29, 5.2)
    // Traditional Palgakjeong octagonal summit pavilion beside N Seoul Tower
    ctx.fillStyle = '#384250'
    ctx.beginPath()
    ctx.moveTo(nx - 22.5, 62.4)
    ctx.quadraticCurveTo(nx - 17, 57.6, nx - 11.5, 62.4)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#bd4033'
    ctx.fillRect(nx - 19.6, 62.4, 5.2, 4.0)

    // ---- Gyeongbokgung Gwanghwamun Gate (cx=170, y=45..109) ----
    const gx = 170
    const stoneG = ctx.createLinearGradient(gx - 45, 0, gx + 45, 0)
    stoneG.addColorStop(0, dark ? '#b8c0cc' : '#f4efe6')
    stoneG.addColorStop(0.55, dark ? '#8d97a6' : '#e2dacd')
    stoneG.addColorStop(1, dark ? '#5c6675' : '#c0b6a6')
    ctx.fillStyle = stoneG
    ctx.beginPath()
    ctx.moveTo(gx - 43.5, 87.5)
    ctx.lineTo(gx + 43.5, 87.5)
    ctx.lineTo(gx + 46, 109)
    ctx.lineTo(gx - 46, 109)
    ctx.closePath()
    ctx.fill()

    ctx.strokeStyle = dark ? 'rgba(20,26,38,0.34)' : 'rgba(118,106,88,0.26)'
    ctx.lineWidth = 0.6
    for (let row = 0; row < 5; row++) {
      const sy = 90.5 + row * 3.8
      ctx.beginPath()
      ctx.moveTo(gx - 44, sy)
      ctx.lineTo(gx + 44, sy)
      ctx.stroke()
      const off = (row % 2) * 3.5
      for (let sx = gx - 41 + off; sx < gx + 42; sx += 7) {
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.lineTo(sx, sy + 3.8)
        ctx.stroke()
      }
    }
    ctx.fillStyle = dark ? '#c4cbd6' : '#f8f4ed'
    for (let px = gx - 43; px <= gx + 39; px += 6.2) ctx.fillRect(px, 85.4, 4.6, 2.3)

    const gateArches = [
      { x: gx - 21.5, rx: 4.8, topY: 100.5 },
      { x: gx, rx: 7.4, topY: 96.8 },
      { x: gx + 21.5, rx: 4.8, topY: 100.5 },
    ]
    for (const a of gateArches) {
      ctx.fillStyle = dark ? '#161b24' : '#353d49'
      ctx.beginPath()
      ctx.moveTo(a.x - a.rx, 109)
      ctx.lineTo(a.x - a.rx, a.topY)
      ctx.arc(a.x, a.topY, a.rx, Math.PI, 0)
      ctx.lineTo(a.x + a.rx, 109)
      ctx.closePath()
      ctx.fill()
      if (a.rx > 6) {
        ctx.fillStyle = dark ? '#6e231c' : '#8c2d23'
        ctx.fillRect(a.x - 5.2, a.topY + 2.5, 4.8, 9.8)
        ctx.fillRect(a.x + 0.4, a.topY + 2.5, 4.8, 9.8)
      }
      ctx.strokeStyle = dark ? '#d2d8e2' : '#ffffff'
      ctx.lineWidth = 1.25
      ctx.beginPath()
      ctx.arc(a.x, a.topY, a.rx + 0.6, Math.PI, 0)
      ctx.stroke()
    }

    const gwG = ctx.createLinearGradient(gx - 28, 0, gx + 28, 0)
    gwG.addColorStop(0, '#d4493a')
    gwG.addColorStop(0.55, '#b8372a')
    gwG.addColorStop(1, '#82231a')
    ctx.fillStyle = gwG
    ctx.fillRect(gx - 27, 74, 54, 12)
    ctx.fillStyle = dark ? '#fbbf24' : '#4a1712'
    if (dark) {
      ctx.shadowColor = 'rgba(251,191,36,0.55)'
      ctx.shadowBlur = 4
    }
    for (let i = -2; i <= 2; i++) ctx.fillRect(gx + i * 9.6 - 3.2, 77.2, 6.4, 7.6)
    ctx.shadowBlur = 0
    for (let i = -3; i <= 3; i++) {
      ctx.fillStyle = '#cf4032'
      ctx.fillRect(gx + i * 8.8 - 1.1, 75.5, 2.2, 10.5)
    }
    ctx.fillStyle = '#257d72'
    ctx.fillRect(gx - 29, 73.2, 58, 2.9)
    ctx.strokeStyle = '#ecc268'
    ctx.lineWidth = 0.85
    ctx.setLineDash([1.6, 1.8])
    ctx.beginPath()
    ctx.moveTo(gx - 28, 74.6)
    ctx.lineTo(gx + 28, 74.6)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = '#f8f4ec'
    ctx.fillRect(gx - 2.6, 74.4, 5.2, 7.4)
    ctx.strokeStyle = '#262d38'
    ctx.lineWidth = 0.7
    ctx.strokeRect(gx - 2.6, 74.4, 5.2, 7.4)

    function drawGiwaRoof(yTop, yBot, topW, botW) {
      const rp = new Path2D()
      rp.moveTo(gx - topW, yTop)
      rp.lineTo(gx + topW, yTop)
      rp.quadraticCurveTo(gx + topW + (botW - topW) * 0.45, yBot - 1.5, gx + botW, yBot - 2.2)
      rp.lineTo(gx + botW - 1.2, yBot + 0.4)
      rp.quadraticCurveTo(gx, yBot - 2.2, gx - botW + 1.2, yBot + 0.4)
      rp.lineTo(gx - botW, yBot - 2.2)
      rp.quadraticCurveTo(gx - topW - (botW - topW) * 0.45, yBot - 1.5, gx - topW, yTop)
      rp.closePath()
      ctx.save()
      ctx.clip(rp)
      const rg = ctx.createLinearGradient(gx - botW, yTop, gx + botW, yBot)
      rg.addColorStop(0, '#4f5a6b')
      rg.addColorStop(0.55, '#353e4c')
      rg.addColorStop(1, '#1e242e')
      ctx.fillStyle = rg
      ctx.fillRect(gx - botW - 2, yTop - 2, botW * 2 + 4, yBot - yTop + 6)
      for (let k = -10; k <= 10; k++) {
        const f = k / 10
        ctx.strokeStyle = f < 0.1 ? 'rgba(255,255,255,0.16)' : 'rgba(10,14,22,0.34)'
        ctx.lineWidth = 0.6
        ctx.beginPath()
        ctx.moveTo(gx + f * topW, yTop)
        ctx.lineTo(gx + f * botW, yBot)
        ctx.stroke()
      }
      ctx.restore()
      ctx.strokeStyle = dark ? '#cbd5e1' : '#f1f5f9'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(gx - topW - 0.5, yTop)
      ctx.lineTo(gx + topW + 0.5, yTop)
      ctx.stroke()
      ctx.fillStyle = dark ? '#e2e8f0' : '#ffffff'
      ctx.beginPath()
      ctx.arc(gx - topW - 0.6, yTop - 0.6, 1.15, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(gx + topW + 0.6, yTop - 0.6, 1.15, 0, Math.PI * 2)
      ctx.fill()
    }

    drawGiwaRoof(62.8, 74.2, 27, 42)
    ctx.fillStyle = gwG
    ctx.fillRect(gx - 18, 56.5, 36, 6.8)
    ctx.fillStyle = '#257d72'
    ctx.fillRect(gx - 19, 55.8, 38, 2)
    drawGiwaRoof(46.2, 58.2, 13.5, 33)

    // Lush Namsan Korean pines, Seoul golden ginkgo (은행나무) & autumn crimson maple (단풍)
    const koPineCols = dark
      ? ['#142b22', '#1d3c30', '#274f3f', '#356652']
      : ['#24523b', '#31694d', '#428060', '#589976']
    const koGinkgoCols = dark
      ? ['#9a6c16', '#c48c20', '#e8b338', '#f8d86c']
      : ['#c78b18', '#e3a626', '#f5c23b', '#fde173']
    const koMapleCols = dark
      ? ['#7f241c', '#a83226', '#cf4838', '#e86a56']
      : ['#a32d22', '#c93c2e', '#e35644', '#f47b67']
    drawFoliageCloud(ctx, 118, 104, 13, 8, koPineCols, 70, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 226, 102, 17, 10, koPineCols, 95, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 241, 103, 14, 8, koGinkgoCols, 90, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 335, 102, 22, 11, koPineCols, 110, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 353, 102, 15, 8.5, koMapleCols, 90, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 365, 104, 10, 7, koGinkgoCols, 55, rng, { flatBottom: true })

    return c.toDataURL('image/webp', 0.94)
  }

  window.TripArtRenderers.en = { back: renderEnBack, front: renderEnFront }
  window.TripArtRenderers.ko = { back: renderKoBack, front: renderKoFront }
})()
