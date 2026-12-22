// High-detail diorama renderers for Chinese (zh-CN) and Japanese (ja).
window.TripArtRenderers = window.TripArtRenderers || {}

;(() => {
  const { mulberry32, makeCanvas, drawFoliageCloud, applyBottomFade, evalSmoothRidge } = window.TripArtHelpers

  // ==================== JAPAN (ja) ====================
  function renderJaBack(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)
    const rng = mulberry32(101)

    // Delicate spring morning / moonlit twilight glow behind Mt. Fuji (fades cleanly before edges)
    const aura = ctx.createRadialGradient(218, 66, 6, 218, 66, 62)
    if (dark) {
      aura.addColorStop(0, 'rgba(147,197,253,0.12)')
      aura.addColorStop(0.55, 'rgba(244,114,182,0.05)')
      aura.addColorStop(1, 'rgba(0,0,0,0)')
    } else {
      aura.addColorStop(0, 'rgba(244,182,202,0.12)')
      aura.addColorStop(0.6, 'rgba(147,197,253,0.06)')
      aura.addColorStop(1, 'rgba(255,255,255,0)')
    }
    ctx.fillStyle = aura
    ctx.fillRect(145, 2, 150, 112)

    const fujiPath = new Path2D()
    fujiPath.moveTo(48, 112)
    fujiPath.bezierCurveTo(118, 104, 166, 68, 198, 13)
    fujiPath.lineTo(206, 14.2)
    fujiPath.lineTo(214, 13.6)
    fujiPath.lineTo(224, 13.2)
    fujiPath.bezierCurveTo(244, 42, 266, 60, 282, 69)
    fujiPath.quadraticCurveTo(291, 67, 297, 73)
    fujiPath.bezierCurveTo(322, 92, 350, 104, 378, 110)
    fujiPath.lineTo(378, 114)
    fujiPath.lineTo(48, 114)
    fujiPath.closePath()

    ctx.save()
    ctx.clip(fujiPath)

    const bodyG = ctx.createLinearGradient(180, 12, 260, 112)
    if (dark) {
      bodyG.addColorStop(0, '#5a769f')
      bodyG.addColorStop(0.55, '#354969')
      bodyG.addColorStop(1, '#1e2b42')
    } else {
      bodyG.addColorStop(0, '#6a87ad')
      bodyG.addColorStop(0.55, '#8ea9c8')
      bodyG.addColorStop(1, '#cad8e8')
    }
    ctx.fillStyle = bodyG
    ctx.fillRect(40, 10, 345, 106)

    const shadeG = ctx.createLinearGradient(206, 12, 336, 108)
    shadeG.addColorStop(0, dark ? 'rgba(14,22,38,0.52)' : 'rgba(42,64,96,0.42)')
    shadeG.addColorStop(0.7, dark ? 'rgba(14,22,38,0.28)' : 'rgba(42,64,96,0.22)')
    shadeG.addColorStop(1, 'rgba(20,30,50,0)')
    ctx.fillStyle = shadeG
    ctx.beginPath()
    ctx.moveTo(211, 13)
    ctx.lineTo(378, 108)
    ctx.lineTo(378, 114)
    ctx.lineTo(228, 114)
    ctx.bezierCurveTo(222, 74, 217, 42, 211, 13)
    ctx.closePath()
    ctx.fill()

    for (let i = 0; i < 22; i++) {
      const t = i / 21
      const topX = 198 + t * 26
      const botX = 72 + t * 296 + (rng() - 0.5) * 10
      const g = ctx.createLinearGradient(topX, 16, botX, 106)
      const col =
        i % 2 === 0
          ? dark
            ? 'rgba(155,185,225,0.09)'
            : 'rgba(255,255,255,0.16)'
          : dark
            ? 'rgba(12,20,34,0.24)'
            : 'rgba(38,58,88,0.16)'
      g.addColorStop(0, col)
      g.addColorStop(0.85, 'rgba(0,0,0,0)')
      ctx.strokeStyle = g
      ctx.lineWidth = 1.2 + rng() * 2.2
      ctx.beginPath()
      ctx.moveTo(topX, 16)
      ctx.quadraticCurveTo((topX + botX) * 0.5 + (t - 0.5) * 14, 62, botX, 106)
      ctx.stroke()
    }

    const snowPath = new Path2D()
    snowPath.moveTo(192, 12)
    snowPath.lineTo(230, 12)
    for (const [x, y] of [
      [258, 48], [248, 41], [244, 52], [235, 42], [230, 54],
      [222, 40], [216, 51], [208, 39], [201, 53], [193, 41],
      [186, 50], [178, 39], [169, 47], [161, 41], [150, 49],
    ]) {
      snowPath.lineTo(x, y)
    }
    snowPath.closePath()

    const snowG = ctx.createLinearGradient(165, 13, 250, 52)
    if (dark) {
      snowG.addColorStop(0, '#eef5ff')
      snowG.addColorStop(0.52, '#d5e4f7')
      snowG.addColorStop(1, '#9ab5d8')
    } else {
      snowG.addColorStop(0, '#ffffff')
      snowG.addColorStop(0.58, '#f4f8fd')
      snowG.addColorStop(1, '#c6d8ec')
    }
    ctx.fillStyle = snowG
    ctx.fill(snowPath)

    ctx.save()
    ctx.clip(snowPath)
    ctx.fillStyle = dark ? 'rgba(60,86,125,0.48)' : 'rgba(116,149,188,0.34)'
    ctx.beginPath()
    ctx.moveTo(212, 13)
    ctx.lineTo(260, 48)
    ctx.lineTo(218, 55)
    ctx.bezierCurveTo(216, 36, 214, 24, 212, 13)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 1.1
    for (const [x1, y1, x2, y2] of [
      [200, 15, 174, 43],
      [206, 16, 192, 46],
      [212, 16, 206, 46],
    ]) {
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    ctx.restore()

    const mistG = ctx.createLinearGradient(0, 74, 0, 112)
    mistG.addColorStop(0, 'rgba(255,255,255,0)')
    mistG.addColorStop(1, dark ? 'rgba(30,43,66,0.65)' : 'rgba(244,247,251,0.72)')
    ctx.fillStyle = mistG
    ctx.fillRect(48, 74, 330, 40)
    ctx.restore()

    applyBottomFade(ctx, 380, 116, 98, 115, 0.55)
    return c.toDataURL('image/webp', 0.94)
  }

  function renderJaFront(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)
    const rng = mulberry32(102)

    const pineCols = dark
      ? ['#142a21', '#1b382b', '#234737', '#2f5b46']
      : ['#1f4833', '#2a5c42', '#377353', '#4b8d68']
    drawFoliageCloud(ctx, 185, 106, 38, 12, pineCols, 110, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 252, 105, 48, 13, pineCols, 140, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 325, 104, 52, 15, pineCols, 150, rng, { flatBottom: true, needle: true })

    // Myojin Torii Gate
    const tx = 180
    for (const dir of [-1, 1]) {
      const pxTop = tx + dir * 13.5
      const pxBot = tx + dir * 15.2
      const pg = ctx.createLinearGradient(pxTop - 2.4, 0, pxTop + 2.4, 0)
      pg.addColorStop(0, '#e04d3e')
      pg.addColorStop(0.55, '#c63528')
      pg.addColorStop(1, '#8c1f16')
      ctx.fillStyle = pg
      ctx.beginPath()
      ctx.moveTo(pxTop - 2.1, 76)
      ctx.lineTo(pxTop + 2.1, 76)
      ctx.lineTo(pxBot + 2.4, 109)
      ctx.lineTo(pxBot - 2.4, 109)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = dark ? '#2a303b' : '#3d4552'
      ctx.fillRect(pxBot - 3.2, 103.5, 6.4, 5.5)
      ctx.fillStyle = 'rgba(255,255,255,0.14)'
      ctx.fillRect(pxBot - 3.2, 103.5, 2.2, 5.5)
    }
    ctx.fillStyle = '#c8382a'
    ctx.fillRect(tx - 21, 82.6, 42, 3.1)
    ctx.fillStyle = '#8b2017'
    ctx.fillRect(tx - 21, 84.8, 42, 0.9)
    ctx.fillStyle = '#242933'
    ctx.fillRect(tx - 15.6, 82.1, 3.8, 1.1)
    ctx.fillRect(tx + 11.8, 82.1, 3.8, 1.1)
    ctx.fillStyle = '#232832'
    ctx.fillRect(tx - 2.6, 76.2, 5.2, 7.2)
    ctx.strokeStyle = '#dfb053'
    ctx.lineWidth = 0.7
    ctx.strokeRect(tx - 2.1, 76.8, 4.2, 6)
    ctx.fillStyle = '#d94234'
    ctx.beginPath()
    ctx.moveTo(tx - 26.5, 73.2)
    ctx.quadraticCurveTo(tx, 77.6, tx + 26.5, 73.2)
    ctx.lineTo(tx + 24.4, 77.2)
    ctx.quadraticCurveTo(tx, 80.2, tx - 24.4, 77.2)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#252b36'
    ctx.lineWidth = 2.1
    ctx.beginPath()
    ctx.moveTo(tx - 27.2, 72.8)
    ctx.quadraticCurveTo(tx, 77.2, tx + 27.2, 72.8)
    ctx.stroke()

    // Five-Story Chureito Pagoda
    const pcx = 312
    ctx.strokeStyle = '#d9aa4b'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(pcx, 12.5)
    ctx.lineTo(pcx, 29.5)
    ctx.stroke()
    ctx.strokeStyle = '#f3cd74'
    ctx.lineWidth = 0.8
    for (let r = 0; r < 5; r++) {
      const ry = 19.5 + r * 2
      ctx.beginPath()
      ctx.moveTo(pcx - 2.1, ry)
      ctx.lineTo(pcx + 2.1, ry)
      ctx.stroke()
    }
    ctx.fillStyle = '#f6d884'
    ctx.beginPath()
    ctx.arc(pcx, 12.2, 1.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#3c4553'
    ctx.fillRect(pcx - 3.6, 29, 7.2, 2.4)

    const tiers = [
      { y: 31.2, roofW: 15, roofH: 7.4, wallW: 7.4, wallH: 6.4 },
      { y: 44.2, roofW: 18.5, roofH: 8.2, wallW: 9.2, wallH: 7.0 },
      { y: 58.2, roofW: 22, roofH: 8.8, wallW: 11.2, wallH: 7.6 },
      { y: 73.2, roofW: 25.5, roofH: 9.4, wallW: 13.2, wallH: 8.2 },
      { y: 89.2, roofW: 29.5, roofH: 10.2, wallW: 15.6, wallH: 11.2 },
    ]
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i]
      const roofBot = t.y + t.roofH
      const wg = ctx.createLinearGradient(pcx - t.wallW, 0, pcx + t.wallW, 0)
      wg.addColorStop(0, '#d84738')
      wg.addColorStop(0.6, '#be3629')
      wg.addColorStop(1, '#852219')
      ctx.fillStyle = wg
      ctx.fillRect(pcx - t.wallW, roofBot - 1, t.wallW * 2, t.wallH + 1)

      ctx.fillStyle = dark ? '#cfc9be' : '#f3eee5'
      const baySpan = (t.wallW * 2 - 4) / 3
      for (let b = 0; b < 3; b++) {
        const bx = pcx - t.wallW + 2 + b * baySpan + 0.9
        ctx.fillRect(bx, roofBot + 1.1, baySpan - 1.8, t.wallH - 2.8)
        if (dark && b === 1) {
          ctx.fillStyle = '#fbbf24'
          ctx.fillRect(bx + 0.5, roofBot + 1.5, baySpan - 2.8, t.wallH - 3.6)
          ctx.fillStyle = '#cfc9be'
        }
      }
      ctx.fillStyle = 'rgba(12,16,24,0.42)'
      ctx.fillRect(pcx - t.wallW, roofBot - 0.8, t.wallW * 2, 1.8)
      if (i < 4) {
        ctx.strokeStyle = '#a82d22'
        ctx.lineWidth = 0.85
        ctx.beginPath()
        ctx.moveTo(pcx - t.wallW - 2, roofBot + t.wallH - 0.6)
        ctx.lineTo(pcx + t.wallW + 2, roofBot + t.wallH - 0.6)
        ctx.stroke()
      }

      const rg = ctx.createLinearGradient(pcx - t.roofW, t.y, pcx + t.roofW, roofBot)
      rg.addColorStop(0, dark ? '#4b5566' : '#566070')
      rg.addColorStop(0.55, dark ? '#343c4a' : '#3d4554')
      rg.addColorStop(1, '#202630')
      ctx.fillStyle = rg
      ctx.beginPath()
      ctx.moveTo(pcx - t.wallW * 0.72, t.y)
      ctx.lineTo(pcx + t.wallW * 0.72, t.y)
      ctx.quadraticCurveTo(pcx + t.roofW * 0.62, roofBot - 1.2, pcx + t.roofW, roofBot - 2.4)
      ctx.lineTo(pcx + t.roofW - 1.2, roofBot + 0.2)
      ctx.quadraticCurveTo(pcx, roofBot - 1.6, pcx - t.roofW + 1.2, roofBot + 0.2)
      ctx.lineTo(pcx - t.roofW, roofBot - 2.4)
      ctx.quadraticCurveTo(pcx - t.roofW * 0.62, roofBot - 1.2, pcx - t.wallW * 0.72, t.y)
      ctx.closePath()
      ctx.fill()

      ctx.strokeStyle = 'rgba(255,255,255,0.16)'
      ctx.lineWidth = 0.55
      for (let k = -3; k <= 3; k++) {
        ctx.beginPath()
        ctx.moveTo(pcx + k * (t.wallW * 0.2), t.y + 0.6)
        ctx.lineTo(pcx + k * (t.roofW * 0.27), roofBot - 1.1)
        ctx.stroke()
      }
      ctx.strokeStyle = dark ? 'rgba(218,224,235,0.42)' : 'rgba(248,244,238,0.82)'
      ctx.lineWidth = 0.75
      ctx.beginPath()
      ctx.moveTo(pcx - t.roofW + 1.2, roofBot + 0.1)
      ctx.quadraticCurveTo(pcx, roofBot - 1.7, pcx + t.roofW - 1.2, roofBot + 0.1)
      ctx.stroke()
    }

    const sakuraCols = dark
      ? ['#8f435c', '#b55b78', '#d97b99', '#f0a6be', '#fbd0df']
      : ['#c96284', '#e07d9e', '#f09db9', '#f9c2d5', '#fff0f5']
    ctx.strokeStyle = dark ? '#342523' : '#4a3531'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(234, 109)
    ctx.quadraticCurveTo(233, 98, 224, 90)
    ctx.moveTo(233, 100)
    ctx.quadraticCurveTo(238, 94, 246, 89)
    ctx.moveTo(356, 109)
    ctx.quadraticCurveTo(355, 98, 348, 91)
    ctx.moveTo(355, 99)
    ctx.quadraticCurveTo(360, 93, 366, 88)
    ctx.stroke()

    drawFoliageCloud(ctx, 224, 90, 21, 13, sakuraCols, 175, rng)
    drawFoliageCloud(ctx, 245, 93, 17, 11, sakuraCols, 140, rng)
    drawFoliageCloud(ctx, 276, 99, 20, 10, sakuraCols, 145, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 355, 92, 21, 13, sakuraCols, 170, rng)
    drawFoliageCloud(ctx, 152, 101, 14, 9, sakuraCols, 85, rng, { flatBottom: true })

    return c.toDataURL('image/webp', 0.94)
  }

  // ==================== CHINESE (zh-CN): Great Wall + Temple of Heaven + Lujiazui ====================
  function renderZhBack(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)
    const rng = mulberry32(233)

    const aura1 = ctx.createRadialGradient(212, 66, 6, 212, 66, 60)
    aura1.addColorStop(0, dark ? 'rgba(251,191,36,0.16)' : 'rgba(246,196,92,0.14)')
    aura1.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = aura1
    ctx.fillRect(140, 4, 144, 110)

    const aura2 = ctx.createRadialGradient(312, 64, 4, 312, 64, 58)
    aura2.addColorStop(0, dark ? 'rgba(56,189,248,0.14)' : 'rgba(110,178,232,0.12)')
    aura2.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = aura2
    ctx.fillRect(246, 4, 130, 110)

    function drawQingluRange(peaks, crestCol, midCol, baseCol, goldRim) {
      const p = new Path2D()
      p.moveTo(peaks[0][0], 114)
      for (let x = peaks[0][0]; x <= peaks[peaks.length - 1][0]; x += 2) p.lineTo(x, evalSmoothRidge(peaks, x))
      p.lineTo(peaks[peaks.length - 1][0], 114)
      p.closePath()
      ctx.save()
      ctx.clip(p)
      const minY = Math.min(...peaks.map(pt => pt[1]))
      const last = peaks[peaks.length - 1]
      const g = ctx.createLinearGradient(0, minY, 0, 112)
      g.addColorStop(0, crestCol)
      g.addColorStop(0.54, midCol)
      g.addColorStop(1, baseCol)
      ctx.fillStyle = g
      ctx.fillRect(peaks[0][0] - 4, minY - 4, last[0] - peaks[0][0] + 8, 120 - minY)
      if (goldRim) {
        ctx.strokeStyle = goldRim
        ctx.lineWidth = 1.5
        ctx.beginPath()
        for (let x = peaks[0][0]; x <= last[0]; x += 2) {
          const y = evalSmoothRidge(peaks, x) + 0.8
          if (x === peaks[0][0]) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.restore()
    }

    const farPeaks = [
      [22, 108], [52, 82], [84, 62], [116, 74], [150, 48],
      [186, 66], [224, 44], [262, 66], [300, 82], [336, 98], [368, 110],
    ]
    drawQingluRange(
      farPeaks,
      dark ? 'rgba(66,104,134,0.54)' : 'rgba(98,148,168,0.48)',
      dark ? 'rgba(42,68,92,0.34)' : 'rgba(148,186,192,0.30)',
      dark ? 'rgba(24,34,50,0.06)' : 'rgba(232,226,208,0.06)',
      dark ? 'rgba(248,210,125,0.16)' : 'rgba(242,216,154,0.42)',
    )

    const wallPeaks = [
      [40, 110], [66, 86], [92, 68], [118, 78], [142, 60],
      [168, 72], [202, 74], [244, 86], [284, 108],
    ]
    drawQingluRange(
      wallPeaks,
      dark ? 'rgba(42,78,86,0.74)' : 'rgba(72,126,124,0.62)',
      dark ? 'rgba(28,50,62,0.64)' : 'rgba(116,158,150,0.42)',
      dark ? 'rgba(18,28,42,0.14)' : 'rgba(218,220,206,0.12)',
      dark ? 'rgba(248,214,132,0.22)' : 'rgba(246,222,162,0.52)',
    )

    // Great Wall + Watchtowers
    const wallStart = 54
    const wallEnd = 172
    const wallGrad = ctx.createLinearGradient(wallStart, 54, wallEnd, 96)
    if (dark) {
      wallGrad.addColorStop(0, '#8490a3')
      wallGrad.addColorStop(0.5, '#a4afc0')
      wallGrad.addColorStop(1, '#707c8f')
    } else {
      wallGrad.addColorStop(0, '#d2c7b4')
      wallGrad.addColorStop(0.45, '#ebe2d1')
      wallGrad.addColorStop(1, '#c5baaa')
    }
    ctx.fillStyle = wallGrad
    ctx.beginPath()
    for (let x = wallStart; x <= wallEnd; x += 2) {
      const t = (x - wallStart) / (wallEnd - wallStart)
      const y = evalSmoothRidge(wallPeaks, x) - (3.2 + Math.sin(t * Math.PI) * 2.6)
      if (x === wallStart) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    for (let x = wallEnd; x >= wallStart; x -= 2) ctx.lineTo(x, evalSmoothRidge(wallPeaks, x) + 1.3)
    ctx.closePath()
    ctx.fill()

    for (let x = wallStart + 3; x <= wallEnd - 3; x += 3.1) {
      const t = (x - wallStart) / (wallEnd - wallStart)
      const topY = evalSmoothRidge(wallPeaks, x) - (3.2 + Math.sin(t * Math.PI) * 2.6)
      ctx.fillStyle = dark ? '#d0d8e4' : '#faf5eb'
      ctx.fillRect(x - 0.9, topY - 1.4, 1.8, 1.5)
    }
    if (dark) {
      ctx.shadowColor = 'rgba(251,191,36,0.72)'
      ctx.shadowBlur = 3.5
      ctx.strokeStyle = 'rgba(253,224,141,0.72)'
      ctx.lineWidth = 1.0
      ctx.beginPath()
      for (let x = wallStart + 5; x <= wallEnd - 5; x += 2) {
        const t = (x - wallStart) / (wallEnd - wallStart)
        const y = evalSmoothRidge(wallPeaks, x) - (3.2 + Math.sin(t * Math.PI) * 2.6) - 0.35
        if (x === wallStart + 5) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
      ctx.shadowBlur = 0
    }

    function drawWatchtower(tx, scale) {
      const baseY = evalSmoothRidge(wallPeaks, tx) + 1.2
      const w = 13.8 * scale
      const h = 11.6 * scale
      const topY = baseY - h
      const tg = ctx.createLinearGradient(tx - w * 0.5, topY, tx + w * 0.5, baseY)
      if (dark) {
        tg.addColorStop(0, '#c2cbd8')
        tg.addColorStop(0.55, '#8f9cad')
        tg.addColorStop(1, '#546072')
      } else {
        tg.addColorStop(0, '#f4ede0')
        tg.addColorStop(0.55, '#dcd2c2')
        tg.addColorStop(1, '#b1a593')
      }
      ctx.fillStyle = tg
      ctx.beginPath()
      ctx.moveTo(tx - w * 0.44, topY)
      ctx.lineTo(tx + w * 0.44, topY)
      ctx.lineTo(tx + w * 0.54, baseY)
      ctx.lineTo(tx - w * 0.54, baseY)
      ctx.closePath()
      ctx.fill()
      const mw = (w * 0.94) / 7
      ctx.fillStyle = dark ? '#dae1ec' : '#fcf8f0'
      for (let m = 0; m < 4; m++) ctx.fillRect(tx - w * 0.47 + m * mw * 2, topY - 1.9 * scale, mw * 1.15, 2.0 * scale)
      const archY = topY + h * 0.46
      const archR = 1.15 * scale
      for (const off of [-0.26, 0, 0.26]) {
        const ax = tx + off * w
        if (dark) {
          ctx.fillStyle = '#fde08d'
          ctx.shadowColor = 'rgba(251,191,36,0.9)'
          ctx.shadowBlur = 3.5
        } else {
          ctx.fillStyle = '#5a5045'
        }
        ctx.beginPath()
        ctx.moveTo(ax - archR, archY + 2.2 * scale)
        ctx.lineTo(ax - archR, archY)
        ctx.arc(ax, archY, archR, Math.PI, 0)
        ctx.lineTo(ax + archR, archY + 2.2 * scale)
        ctx.closePath()
        ctx.fill()
        ctx.shadowBlur = 0
      }
    }
    drawWatchtower(92, 0.96)
    drawWatchtower(142, 1.12)

    // Lujiazui Modern Glass Skyline (Right)
    for (const b of [
      { x: 266, y: 58, w: 16, h: 52 },
      { x: 298, y: 54, w: 15, h: 56 },
      { x: 358, y: 50, w: 18, h: 60 },
    ]) {
      const bg = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h)
      bg.addColorStop(0, dark ? '#344763' : '#c6d6e6')
      bg.addColorStop(1, dark ? '#1d283a' : '#e0eaf2')
      ctx.fillStyle = bg
      ctx.fillRect(b.x, b.y, b.w, b.h)
      ctx.strokeStyle = dark ? 'rgba(148,195,245,0.16)' : 'rgba(255,255,255,0.5)'
      ctx.lineWidth = 0.5
      for (let wy = b.y + 4; wy < b.y + b.h; wy += 4.2) {
        ctx.beginPath()
        ctx.moveTo(b.x + 1, wy)
        ctx.lineTo(b.x + b.w - 1, wy)
        ctx.stroke()
      }
      if (dark) {
        for (let wy = b.y + 5; wy < b.y + b.h - 10; wy += 4.2) {
          for (let wx = b.x + 2; wx < b.x + b.w - 3; wx += 3.8) {
            if (rng() > 0.72) {
              ctx.fillStyle = rng() > 0.45 ? 'rgba(125,211,252,0.55)' : 'rgba(253,224,141,0.52)'
              ctx.fillRect(wx, wy, 2.0, 1.8)
            }
          }
        }
      }
    }

    // Shanghai World Financial Center (with authentic trapezoid portal)
    const swX = 349
    const swPath = new Path2D()
    swPath.moveTo(swX - 10.5, 110)
    swPath.lineTo(swX - 6.8, 25)
    swPath.lineTo(swX + 6.8, 25)
    swPath.lineTo(swX + 10.5, 110)
    swPath.closePath()
    ctx.save()
    ctx.clip(swPath)
    const swG = ctx.createLinearGradient(swX - 10, 25, swX + 10, 110)
    swG.addColorStop(0, dark ? '#58749c' : '#d2e2f2')
    swG.addColorStop(0.5, dark ? '#384e6e' : '#abc2da')
    swG.addColorStop(1, dark ? '#202d42' : '#89a3be')
    ctx.fillStyle = swG
    ctx.fillRect(swX - 12, 24, 24, 88)
    ctx.fillStyle = dark ? 'rgba(148,197,255,0.16)' : 'rgba(255,255,255,0.34)'
    ctx.beginPath()
    ctx.moveTo(swX - 6.8, 25)
    ctx.lineTo(swX + 1, 25)
    ctx.lineTo(swX - 4, 110)
    ctx.lineTo(swX - 10.5, 110)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.beginPath()
    ctx.moveTo(swX - 4.2, 31.5)
    ctx.lineTo(swX + 4.2, 31.5)
    ctx.lineTo(swX + 3.1, 39.2)
    ctx.lineTo(swX - 3.1, 39.2)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    ctx.strokeStyle = dark ? '#38bdf8' : '#f0f6fc'
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.moveTo(swX - 4.2, 31.5)
    ctx.lineTo(swX + 4.2, 31.5)
    ctx.lineTo(swX + 3.1, 39.2)
    ctx.lineTo(swX - 3.1, 39.2)
    ctx.closePath()
    ctx.stroke()

    // Shanghai Tower (632m spiraling glass megatall)
    const stX = 320
    const stPath = new Path2D()
    stPath.moveTo(stX - 13.5, 110)
    stPath.bezierCurveTo(stX - 13.5, 72, stX - 10.5, 36, stX - 5.8, 12.5)
    stPath.lineTo(stX + 5.6, 8.8)
    stPath.bezierCurveTo(stX + 9.5, 34, stX + 13.2, 72, stX + 13.5, 110)
    stPath.closePath()
    ctx.save()
    ctx.clip(stPath)
    const stG = ctx.createLinearGradient(stX - 14, 10, stX + 14, 110)
    if (dark) {
      stG.addColorStop(0, '#6285b3')
      stG.addColorStop(0.45, '#3b5880')
      stG.addColorStop(1, '#1e304a')
    } else {
      stG.addColorStop(0, '#e3f0fc')
      stG.addColorStop(0.48, '#b5cfe8')
      stG.addColorStop(1, '#82a3c4')
    }
    ctx.fillStyle = stG
    ctx.fillRect(stX - 16, 8, 32, 104)
    ctx.strokeStyle = dark ? 'rgba(186,230,253,0.16)' : 'rgba(255,255,255,0.48)'
    ctx.lineWidth = 0.5
    for (let y = 15; y < 108; y += 3.8) {
      ctx.beginPath()
      ctx.moveTo(stX - 14, y)
      ctx.lineTo(stX + 14, y)
      ctx.stroke()
    }
    ctx.fillStyle = dark ? 'rgba(125,211,252,0.22)' : 'rgba(255,255,255,0.44)'
    ctx.beginPath()
    ctx.moveTo(stX - 12.5, 110)
    ctx.bezierCurveTo(stX - 10, 78, stX - 1, 52, stX + 5.6, 8.8)
    ctx.lineTo(stX + 2.2, 10.0)
    ctx.bezierCurveTo(stX - 4.2, 50, stX - 13, 76, stX - 14.5, 110)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = dark ? 'rgba(186,230,253,0.72)' : 'rgba(255,255,255,0.88)'
    ctx.lineWidth = 1.05
    ctx.beginPath()
    ctx.moveTo(stX - 12.5, 110)
    ctx.bezierCurveTo(stX - 9.5, 76, stX - 0.5, 50, stX + 5.4, 9.2)
    ctx.stroke()
    if (dark) {
      for (let y = 18; y < 100; y += 4.2) {
        for (let x = stX - 9; x <= stX + 7; x += 3.6) {
          if (rng() > 0.64) {
            ctx.fillStyle = rng() > 0.4 ? 'rgba(253,224,141,0.68)' : 'rgba(125,211,252,0.72)'
            ctx.fillRect(x, y, 2.0, 1.8)
          }
        }
      }
      ctx.strokeStyle = '#38bdf8'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(stX - 5.6, 12.6)
      ctx.lineTo(stX + 5.6, 8.8)
      ctx.stroke()
    }
    ctx.restore()

    // Jin Mao Tower
    const jmX = 365
    ctx.strokeStyle = dark ? '#cbd5e1' : '#8fa2b8'
    ctx.lineWidth = 1.1
    ctx.beginPath()
    ctx.moveTo(jmX, 27)
    ctx.lineTo(jmX, 36)
    ctx.stroke()
    for (const t of [
      { y: 35, w: 4.0, h: 6 },
      { y: 41, w: 5.5, h: 8 },
      { y: 49, w: 7.0, h: 10 },
      { y: 59, w: 8.4, h: 14 },
      { y: 73, w: 9.8, h: 37 },
    ]) {
      const jg = ctx.createLinearGradient(jmX - t.w, 0, jmX + t.w, 0)
      jg.addColorStop(0, dark ? '#647d9e' : '#d6e0ec')
      jg.addColorStop(0.55, dark ? '#425570' : '#b2c0d2')
      jg.addColorStop(1, dark ? '#253245' : '#8e9fb4')
      ctx.fillStyle = jg
      ctx.fillRect(jmX - t.w, t.y, t.w * 2, t.h)
      ctx.fillStyle = dark ? 'rgba(253,224,141,0.45)' : 'rgba(255,255,255,0.78)'
      ctx.fillRect(jmX - t.w, t.y, t.w * 2, 0.8)
    }

    applyBottomFade(ctx, 380, 116, 94, 115, 0.65)
    return c.toDataURL('image/webp', 0.94)
  }

  function renderZhFront(dark) {
    const { c, ctx } = makeCanvas(380, 116, 2)
    const rng = mulberry32(234)

    // Oriental Pearl Tower
    const opX = 288
    ctx.strokeStyle = dark ? '#e2e8f0' : '#9aa8ba'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(opX, 17)
    ctx.lineTo(opX, 27)
    ctx.stroke()
    ctx.strokeStyle = dark ? '#f8fafc' : '#b8c4d4'
    ctx.lineWidth = 1.05
    ctx.beginPath()
    ctx.moveTo(opX, 6.5)
    ctx.lineTo(opX, 17.5)
    ctx.stroke()
    if (dark) {
      const bg = ctx.createRadialGradient(opX, 6.2, 0.4, opX, 6.2, 5.5)
      bg.addColorStop(0, 'rgba(244,63,94,0.92)')
      bg.addColorStop(1, 'rgba(244,63,94,0)')
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.arc(opX, 6.2, 5.5, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#f43f5e'
    ctx.beginPath()
    ctx.arc(opX, 6.2, 1.35, 0, Math.PI * 2)
    ctx.fill()

    const shaftCol = dark ? '#cbd5e1' : '#d8e0ea'
    const shaftShade = dark ? '#7e8da3' : '#9aa7b8'
    ctx.strokeStyle = shaftShade
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(opX - 5.5, 76)
    ctx.lineTo(opX - 15.5, 108.5)
    ctx.moveTo(opX + 5.5, 76)
    ctx.lineTo(opX + 15.5, 108.5)
    ctx.stroke()
    ctx.fillStyle = dark ? '#475569' : '#c6d0dc'
    ctx.fillRect(opX - 17, 105.5, 34, 3.5)
    ctx.fillStyle = shaftShade
    ctx.fillRect(opX - 4.2, 39, 1.5, 67)
    ctx.fillRect(opX + 2.7, 39, 1.5, 67)
    ctx.fillStyle = shaftCol
    ctx.fillRect(opX - 1.1, 35, 2.2, 71)
    ctx.strokeStyle = dark ? '#94a3b8' : '#b4c0cf'
    ctx.lineWidth = 0.85
    for (const ry of [51, 60, 86, 96]) {
      ctx.beginPath()
      ctx.moveTo(opX - 4.4, ry)
      ctx.lineTo(opX + 4.4, ry)
      ctx.stroke()
    }

    function drawPearlSphere(sx, sy, r, hasRing) {
      if (dark) {
        const glow = ctx.createRadialGradient(sx, sy, r * 0.4, sx, sy, r * 2.1)
        glow.addColorStop(0, 'rgba(244,114,182,0.52)')
        glow.addColorStop(0.6, 'rgba(168,85,247,0.18)')
        glow.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(sx, sy, r * 2.1, 0, Math.PI * 2)
        ctx.fill()
      }
      const g = ctx.createRadialGradient(sx - r * 0.34, sy - r * 0.34, r * 0.12, sx, sy, r)
      if (dark) {
        g.addColorStop(0, '#fbcfe8')
        g.addColorStop(0.38, '#ec4899')
        g.addColorStop(0.78, '#a21caf')
        g.addColorStop(1, '#581c87')
      } else {
        g.addColorStop(0, '#fce7f3')
        g.addColorStop(0.36, '#e05893')
        g.addColorStop(0.78, '#b5316d')
        g.addColorStop(1, '#7a1c4b')
      }
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(sx, sy, r, 0, Math.PI * 2)
      ctx.fill()
      if (hasRing) {
        ctx.strokeStyle = dark ? '#fde68a' : 'rgba(255,255,255,0.82)'
        ctx.lineWidth = r > 6 ? 1.25 : 0.9
        ctx.beginPath()
        ctx.ellipse(sx, sy + 0.3, r * 0.96, r * 0.24, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    drawPearlSphere(opX, 27.2, 2.7, false)
    drawPearlSphere(opX, 39.2, 6.4, true)
    drawPearlSphere(opX, 72.8, 8.6, true)
    drawPearlSphere(opX - 10.2, 91.2, 2.1, false)
    drawPearlSphere(opX + 10.2, 91.2, 2.1, false)

    // Temple of Heaven
    const cx = 205
    for (const t of [
      { y: 102.2, w: 62, h: 6.8 },
      { y: 95.8, w: 53, h: 6.4 },
      { y: 89.6, w: 44, h: 6.2 },
    ]) {
      const mg = ctx.createLinearGradient(cx - t.w, 0, cx + t.w, 0)
      if (dark) {
        mg.addColorStop(0, '#c6cdd8')
        mg.addColorStop(0.52, '#9ba5b5')
        mg.addColorStop(1, '#667080')
      } else {
        mg.addColorStop(0, '#fdfaf3')
        mg.addColorStop(0.52, '#eee6d8')
        mg.addColorStop(1, '#d3c8b6')
      }
      ctx.fillStyle = mg
      ctx.fillRect(cx - t.w, t.y, t.w * 2, t.h)
      ctx.fillStyle = dark ? 'rgba(20,26,38,0.45)' : 'rgba(122,106,84,0.28)'
      ctx.fillRect(cx - t.w, t.y + 1.6, t.w * 2, 1.05)
      ctx.fillStyle = dark ? '#dce2ec' : '#ffffff'
      ctx.fillRect(cx - t.w - 1.4, t.y + 0.5, 1.8, 1.0)
      ctx.fillRect(cx + t.w - 0.4, t.y + 0.5, 1.8, 1.0)
      for (let px = cx - t.w + 2; px <= cx + t.w - 2; px += 3.8) {
        if (Math.abs(px - cx) < 9.5) continue
        ctx.fillRect(px - 0.5, t.y - 1.6, 1.0, 2.2)
      }
    }

    ctx.fillStyle = dark ? '#cfd6e0' : '#fffdf8'
    ctx.beginPath()
    ctx.moveTo(cx - 8, 89.6)
    ctx.lineTo(cx + 8, 89.6)
    ctx.lineTo(cx + 11.4, 109)
    ctx.lineTo(cx - 11.4, 109)
    ctx.closePath()
    ctx.fill()
    const danbiG = ctx.createLinearGradient(cx, 90, cx, 109)
    danbiG.addColorStop(0, dark ? '#b8b09c' : '#efe3c8')
    danbiG.addColorStop(1, dark ? '#8e8878' : '#dfd2b5')
    ctx.fillStyle = danbiG
    ctx.beginPath()
    ctx.moveTo(cx - 3.2, 90)
    ctx.lineTo(cx + 3.2, 90)
    ctx.lineTo(cx + 4.6, 109)
    ctx.lineTo(cx - 4.6, 109)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = dark ? 'rgba(28,36,50,0.45)' : 'rgba(128,112,88,0.38)'
    ctx.lineWidth = 0.65
    for (let sy = 92; sy < 108.5; sy += 2.2) {
      const sp = 8 + ((sy - 89.6) / 19.4) * 3.4
      const inn = 3.2 + ((sy - 89.6) / 19.4) * 1.4
      ctx.beginPath()
      ctx.moveTo(cx - sp + 0.7, sy)
      ctx.lineTo(cx - inn - 0.4, sy)
      ctx.moveTo(cx + inn + 0.4, sy)
      ctx.lineTo(cx + sp - 0.7, sy)
      ctx.stroke()
    }
    ctx.strokeStyle = dark ? '#e2e8f0' : '#ffffff'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(cx - 8, 89)
    ctx.lineTo(cx - 11.4, 109)
    ctx.moveTo(cx + 8, 89)
    ctx.lineTo(cx + 11.4, 109)
    ctx.stroke()

    const hallW = 35
    const wallG = ctx.createLinearGradient(cx - hallW, 0, cx + hallW, 0)
    wallG.addColorStop(0, '#e34e3d')
    wallG.addColorStop(0.5, '#c23628')
    wallG.addColorStop(1, '#7e1e15')
    ctx.fillStyle = wallG
    ctx.fillRect(cx - hallW, 74.0, hallW * 2, 15.6)

    for (let i = -3; i <= 3; i++) {
      const dx = cx + i * 8.9 - 3.1
      if (dark) {
        ctx.fillStyle = Math.abs(i) <= 1 ? '#fbbf24' : '#d97706'
        ctx.shadowColor = 'rgba(251,191,36,0.55)'
        ctx.shadowBlur = 3.5
      } else {
        ctx.fillStyle = Math.abs(i) <= 1 ? '#8a2318' : '#731b13'
      }
      ctx.fillRect(dx, 78.6, 6.2, 10.8)
      ctx.shadowBlur = 0
      ctx.strokeStyle = dark ? '#fef08a' : '#efc368'
      ctx.lineWidth = 0.55
      ctx.strokeRect(dx, 78.6, 6.2, 10.8)
      ctx.beginPath()
      ctx.moveTo(dx + 3.1, 78.6)
      ctx.lineTo(dx + 3.1, 89.4)
      ctx.moveTo(dx, 83.2)
      ctx.lineTo(dx + 6.2, 83.2)
      ctx.stroke()
    }
    for (let i = -4; i <= 4; i++) {
      const px = cx + i * 8.6
      ctx.fillStyle = '#d44334'
      ctx.fillRect(px - 1.0, 76.2, 2.0, 13.4)
      ctx.fillStyle = '#f2c86a'
      ctx.fillRect(px - 1.2, 76.2, 2.4, 0.9)
    }

    function drawCaihuaFrieze(fy, fw) {
      ctx.fillStyle = '#1b559c'
      ctx.fillRect(cx - fw, fy, fw * 2, 1.4)
      ctx.fillStyle = '#197c70'
      ctx.fillRect(cx - fw, fy + 1.3, fw * 2, 2.0)
      ctx.strokeStyle = '#f6ce70'
      ctx.lineWidth = 0.85
      ctx.setLineDash([1.4, 1.5])
      ctx.beginPath()
      ctx.moveTo(cx - fw + 1, fy + 2.2)
      ctx.lineTo(cx + fw - 1, fy + 2.2)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#f5ca64'
      ctx.fillRect(cx - fw, fy + 3.2, fw * 2, 0.65)
    }
    drawCaihuaFrieze(73.6, hallW + 1.2)
    ctx.fillStyle = '#1a4a8a'
    ctx.fillRect(cx - 3.6, 74.3, 7.2, 4.6)
    ctx.strokeStyle = '#f6ce70'
    ctx.lineWidth = 0.75
    ctx.strokeRect(cx - 3.6, 74.3, 7.2, 4.6)
    ctx.fillStyle = '#fde68a'
    ctx.fillRect(cx - 1.8, 76.0, 3.6, 1.1)

    function drawImperialRoof(yTop, yBot, topW, botW, isConical) {
      const p = new Path2D()
      if (isConical) {
        p.moveTo(cx, yTop)
        p.quadraticCurveTo(cx + botW * 0.44, yTop + (yBot - yTop) * 0.62, cx + botW, yBot - 1.6)
        p.lineTo(cx + botW - 1.1, yBot + 0.4)
        p.quadraticCurveTo(cx, yBot - 2.9, cx - botW + 1.1, yBot + 0.4)
        p.lineTo(cx - botW, yBot - 1.6)
        p.quadraticCurveTo(cx - botW * 0.44, yTop + (yBot - yTop) * 0.62, cx, yTop)
      } else {
        p.moveTo(cx - topW, yTop)
        p.lineTo(cx + topW, yTop)
        p.quadraticCurveTo(cx + topW + (botW - topW) * 0.48, yBot - 2.0, cx + botW, yBot - 1.6)
        p.lineTo(cx + botW - 1.1, yBot + 0.4)
        p.quadraticCurveTo(cx, yBot - 2.9, cx - botW + 1.1, yBot + 0.4)
        p.lineTo(cx - botW, yBot - 1.6)
        p.quadraticCurveTo(cx - topW - (botW - topW) * 0.48, yBot - 2.0, cx - topW, yTop)
      }
      p.closePath()
      ctx.save()
      ctx.clip(p)
      const rg = ctx.createLinearGradient(cx - botW, yTop, cx + botW, yBot)
      rg.addColorStop(0, '#53a8f5')
      rg.addColorStop(0.24, '#2d7ed8')
      rg.addColorStop(0.58, '#1b53a0')
      rg.addColorStop(1, '#0e2b5c')
      ctx.fillStyle = rg
      ctx.fillRect(cx - botW - 2, yTop - 2, botW * 2 + 4, yBot - yTop + 6)
      const ribs = Math.round(botW / 2.5)
      for (let k = -ribs; k <= ribs; k++) {
        const f = k / ribs
        const sx = isConical ? cx : cx + f * topW
        const ex = cx + f * botW
        ctx.strokeStyle = f < 0.18 ? 'rgba(255,255,255,0.28)' : 'rgba(6,18,44,0.38)'
        ctx.lineWidth = 0.6
        ctx.beginPath()
        ctx.moveTo(sx, yTop)
        ctx.quadraticCurveTo((sx + ex) * 0.5, (yTop + yBot) * 0.56, ex, yBot)
        ctx.stroke()
      }
      ctx.restore()
      ctx.strokeStyle = '#f8d274'
      ctx.lineWidth = 1.25
      ctx.beginPath()
      ctx.moveTo(cx - botW, yBot - 1.4)
      ctx.quadraticCurveTo(cx - botW * 0.88, yBot + 0.5, cx - botW * 0.72, yBot - 0.2)
      ctx.quadraticCurveTo(cx, yBot - 3.0, cx + botW * 0.72, yBot - 0.2)
      ctx.quadraticCurveTo(cx + botW * 0.88, yBot + 0.5, cx + botW, yBot - 1.4)
      ctx.stroke()
      ctx.fillStyle = '#fde68a'
      ctx.beginPath()
      ctx.arc(cx - botW, yBot - 1.6, 0.9, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(cx + botW, yBot - 1.6, 0.9, 0, Math.PI * 2)
      ctx.fill()
    }

    drawImperialRoof(62.4, 74.4, 36, 53, false)
    ctx.fillStyle = wallG
    ctx.fillRect(cx - 27, 55.2, 54, 7.8)
    drawCaihuaFrieze(54.5, 27.5)
    drawImperialRoof(45.8, 56.8, 27, 43.5, false)
    ctx.fillStyle = wallG
    ctx.fillRect(cx - 19, 39.4, 38, 7.0)
    drawCaihuaFrieze(38.8, 19.5)
    drawImperialRoof(20.0, 41.4, 0, 34, true)

    const finHalo = ctx.createRadialGradient(cx, 18.2, 0.5, cx, 18.2, 8.5)
    finHalo.addColorStop(0, dark ? 'rgba(253,224,141,0.75)' : 'rgba(250,204,92,0.50)')
    finHalo.addColorStop(1, 'rgba(250,204,92,0)')
    ctx.fillStyle = finHalo
    ctx.beginPath()
    ctx.arc(cx, 18.2, 8.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#cf8d22'
    ctx.beginPath()
    ctx.ellipse(cx, 21.0, 4.6, 1.8, 0, 0, Math.PI * 2)
    ctx.fill()
    const fg = ctx.createRadialGradient(cx - 0.9, 17.4, 0.4, cx, 18.2, 3.2)
    fg.addColorStop(0, '#fff9d6')
    fg.addColorStop(0.45, '#f7c95c')
    fg.addColorStop(1, '#b87616')
    ctx.fillStyle = fg
    ctx.beginPath()
    ctx.arc(cx, 18.2, 2.8, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#fef08a'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(cx, 13.4)
    ctx.lineTo(cx, 16.0)
    ctx.stroke()

    // White Marble Huabiao
    const hx = 136
    ctx.fillStyle = dark ? '#9aa4b3' : '#ece4d6'
    ctx.fillRect(hx - 4.0, 105.6, 8.0, 3.4)
    ctx.fillStyle = dark ? '#c2cad6' : '#fcf9f2'
    ctx.fillRect(hx - 2.9, 104.0, 5.8, 1.7)
    const hsg = ctx.createLinearGradient(hx - 1.6, 0, hx + 1.6, 0)
    hsg.addColorStop(0, dark ? '#dce2ec' : '#ffffff')
    hsg.addColorStop(0.6, dark ? '#a6b0bf' : '#e5ddd0')
    hsg.addColorStop(1, dark ? '#6e7888' : '#bfb4a2')
    ctx.fillStyle = hsg
    ctx.fillRect(hx - 1.35, 81.5, 2.7, 22.8)
    ctx.fillStyle = dark ? '#d2d9e4' : '#faf6ee'
    ctx.beginPath()
    ctx.moveTo(hx - 5.2, 85.4)
    ctx.quadraticCurveTo(hx - 2.6, 83.6, hx + 5.2, 85.4)
    ctx.quadraticCurveTo(hx + 2.6, 87.0, hx - 5.2, 85.4)
    ctx.fill()
    ctx.fillStyle = dark ? '#dce2ec' : '#ffffff'
    ctx.fillRect(hx - 2.3, 80.2, 4.6, 1.4)
    ctx.fillStyle = dark ? '#e5c16a' : '#d8a648'
    ctx.beginPath()
    ctx.arc(hx, 79.1, 1.25, 0, Math.PI * 2)
    ctx.fill()

    // Jade-Marble Arch Bridge
    const bx = 96
    ctx.fillStyle = dark ? '#9ea8b8' : '#efe7d8'
    ctx.beginPath()
    ctx.moveTo(bx - 25, 109)
    ctx.quadraticCurveTo(bx, 91.5, bx + 25, 109)
    ctx.lineTo(bx + 15.5, 109)
    ctx.quadraticCurveTo(bx, 98, bx - 15.5, 109)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = dark ? '#dce2ec' : '#ffffff'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(bx - 26.5, 102.0)
    ctx.quadraticCurveTo(bx, 90.2, bx + 26.5, 102.0)
    ctx.stroke()

    const cypressCols = dark
      ? ['#122c21', '#1b3e2f', '#25523f', '#346b53']
      : ['#1b4833', '#275f44', '#357857', '#4a926d']
    const ginkgoCols = dark
      ? ['#9e6e18', '#c48d24', '#e6b23a', '#f7d56a']
      : ['#c98c1c', '#e3a728', '#f5c23b', '#fde073']
    const mapleCols = dark
      ? ['#7d2620', '#a63329', '#cc4839', '#e86c58']
      : ['#9e2f26', '#c43e32', '#e05846', '#f27c68']

    drawFoliageCloud(ctx, 146, 102, 13, 8.5, cypressCols, 85, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 126, 103, 10.5, 7.5, ginkgoCols, 70, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 266, 103, 14, 8.5, cypressCols, 90, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 255, 104, 10, 7, mapleCols, 65, rng, { flatBottom: true })
    drawFoliageCloud(ctx, 326, 104, 16, 7.5, cypressCols, 95, rng, { flatBottom: true, needle: true })
    drawFoliageCloud(ctx, 366, 103, 13, 8, ginkgoCols, 75, rng, { flatBottom: true })

    return c.toDataURL('image/webp', 0.94)
  }

  window.TripArtRenderers.ja = { back: renderJaBack, front: renderJaFront }
  window.TripArtRenderers.zh = { back: renderZhBack, front: renderZhFront }
})()
