<script setup lang="ts">
import { ref } from 'vue'
import { systemNames, type DownloadAsset } from '../../lib/downloads'
import PlatformIcon from './PlatformIcon.vue'

defineProps<{ asset: DownloadAsset; version: string }>()
const tilt = ref(0)
const editions = {
  mac: { sky: ['#ffe5a1', '#ffc03c', '#ee7613'], hills: ['#f79927', '#d06621', '#a1431d', '#582c21'] },
  win: { sky: ['#dbf3ea', '#98cfce', '#519cac'], hills: ['#70bdbe', '#4e9ca5', '#337184', '#254555'] },
  linux: { sky: ['#f4e1ff', '#d5b5e5', '#9d6cba'], hills: ['#b996cd', '#9470ae', '#71538e', '#4b365d'] },
}

function followPointer(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  tilt.value = ((event.clientX - rect.left) / rect.width - 0.5) * 32
}
</script>

<template>
  <div class="exhibit" aria-hidden="true" @pointermove="followPointer" @pointerleave="tilt = 0">
    <div class="box" :style="{ '--turn': tilt + 'deg', '--cover-light': editions[asset.system].sky[0], '--cover-shade': editions[asset.system].sky[1] }">
      <div class="spine">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" focusable="false">
          <path d="M12 2.5l8 4.75v9.5l-8 4.75-8-4.75v-9.5Z M8 9l3 3-3 3m5 0h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <strong>Kona</strong>
        <span>{{ version }}</span>
      </div>
      <div class="cover">
        <svg viewBox="0 0 360 460" fill="none" focusable="false">
          <defs>
            <linearGradient id="sky" x2=".25" y2="1">
              <stop :stop-color="editions[asset.system].sky[0]" />
              <stop offset=".47" :stop-color="editions[asset.system].sky[1]" />
              <stop offset="1" :stop-color="editions[asset.system].sky[2]" />
            </linearGradient>
            <path id="pine" d="M0 0 -2 8 -1 8 -4 15 -2 14 -6 22 -3 21 -8 31 -1 29 -1 34 1 34 1 29 8 31 3 21 6 22 2 14 4 15 1 8 2 8Z" />
            <pattern id="ink" width="3" height="3" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r=".65" fill="#542508" />
            </pattern>
          </defs>
          <path fill="url(#sky)" d="M0 0H360V460H0Z" />
          <text x="24" y="108" font-size="108" font-weight="770" letter-spacing="-7" fill="#211d1b">Kona</text>
          <path d="M28 133H330" stroke="#382412" stroke-width="1.3" />
          <g fill="#392714" font-size="11" letter-spacing="1.8" font-weight="650" font-family="var(--font-mono)">
            <text x="29" y="155">DESKTOP</text><text x="332" y="155" text-anchor="end">{{ version }}</text>
          </g>
          <circle cx="253" cy="260" r="74" fill="#fff3ce" />
          <path d="M0 187h78m-61 7h92m-122 53h77m228-46h92m-75 7h51M120 228h96m-73 7h46" stroke="#fff1ba" stroke-width="2" opacity=".75" />
          <g stroke="#392714" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path v-if="asset.system === 'mac'" d="M200 219Q211 210 224 218Q232 206 244 203M259 197q7-6 15-3 6-6 14-6" />
            <path v-else-if="asset.system === 'win'" d="M236 230V200l34-6v36Zm17-33v33m-17-16h34" />
            <path v-else d="m234 201 13 12-13 12m22 0h17" />
          </g>
          <path :fill="editions[asset.system].hills[0]" d="M0 273 47 250 73 261 100 254 125 265 145 256 211 280 254 268 269 273 339 237 360 240V400H0Z" />
          <path :fill="editions[asset.system].hills[1]" d="M0 251 35 269 60 267 72 274 85 272 150 302 191 298 217 289 229 291 258 282 280 285 340 266 360 271V420H0Z" />
          <path :fill="editions[asset.system].hills[2]" d="M0 297 70 314 132 310 144 302 166 302 195 290 219 292 257 276 284 278 324 256 335 257 360 240V460H0Z" />
          <path fill="url(#ink)" opacity=".35" d="M132 310 144 302 166 302 195 290 219 292 257 276 284 278 324 256 335 257 360 240V340H130Z" />
          <path :fill="editions[asset.system].hills[3]" d="M0 272 46 281 85 303 110 310 143 313 193 331 248 332 307 360 360 360V460H0Z" />
          <g :fill="editions[asset.system].hills[3]">
            <use v-for="i in 53" :key="i" href="#pine" :transform="'translate(' + (i*4-5) + ' ' + (252 + i*1.24 + i*17%11) + ') scale(.67)'" />
          </g>
          <g fill="#221e1d">
            <path d="M0 355Q83 358 160 338T360 297V460H0Z" />
            <use v-for="i in 68" :key="i" href="#pine" :transform="'translate(' + (i*5.5-8) + ' ' + (340 - i*.98 - i*13%16) + ') scale(' + (.94 + (i*7%11)/22) + ')'" />
            <use href="#pine" transform="translate(330 220) scale(3.5)" />
            <use href="#pine" transform="translate(295 249) scale(2.6)" />
            <use href="#pine" transform="translate(30 295) scale(2.8)" />
            <use href="#pine" transform="translate(72 313) scale(1.9)" />
          </g>
          <path d="M28 388H332" stroke="#fff4ce" opacity=".4" />
        </svg>
        <div :key="asset.name" class="imprint">
          <PlatformIcon :system="asset.system" :size="24" />
          <b>{{ systemNames[asset.system] }}</b>
          <span>{{ asset.arch.toUpperCase() }}</span>
          <i />
        </div>
      </div>
      <div class="top" />
    </div>
  </div>
</template>

<style scoped>
.exhibit {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 1.06;
  isolation: isolate;
  user-select: none;
  container-type: inline-size;
}
.exhibit::before, .exhibit::after { content: ''; position: absolute; pointer-events: none; z-index: -1; }
.exhibit::before {
  inset: -9%;
  background: radial-gradient(circle, var(--au-accent-border) .8px, transparent 1px) center / 15px 15px,
              radial-gradient(ellipse at 48% 60%, color-mix(in srgb, var(--atelier-accent) 25%, transparent), transparent 69%);
  mask-image: radial-gradient(ellipse, black 37%, transparent 72%);
}
.exhibit::after {
  width: 77%;
  height: 14%;
  bottom: 1%;
  left: 8%;
  background: radial-gradient(ellipse, #24150777, transparent 68%);
  transform: rotate(-6deg);
  filter: blur(1.5cqw);
}
.box {
  position: relative;
  --width: 58cqw;
  --height: calc(var(--width) * 46 / 36);
  --depth: 14cqw;
  --angle: calc(29deg + var(--turn));
  --pose: translateX(2cqw) rotateZ(-6deg) rotateX(-15deg) rotateY(var(--angle));
  width: var(--width);
  height: var(--height);
  perspective: 1420px;
  pointer-events: none;
}
/* Rotate all three faces around the cover center without nested 3D contexts. */
.cover, .spine, .top {
  position: absolute;
  border-radius: .55cqw;
  transition: transform .32s ease-out;
}
.cover { transform: var(--pose); inset: 0; background: #241f1c; overflow: hidden; }
.cover svg { width: 100%; height: 100%; display: block; }
.cover::after, .spine::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(109deg, #ffffff20, transparent 48%, #5f2c0715),
    linear-gradient(90deg, #fff7d422, #fff7d403 1.8%, #36240925 2%, #fff7d425 2.4%, transparent 3%);
  box-shadow: inset 1px 1px 2px #fff8, inset -1px -1px 2px #32160047;
  border-radius: inherit;
}
.spine {
  inset: 0 auto 0 0;
  width: var(--depth);
  transform-origin: left center;
  transform: translateX(calc(var(--width) / 2)) var(--pose)
    translateX(calc(var(--width) / -2)) rotateY(-90deg) translateX(-100%);
  background: linear-gradient(90deg, #191715, #332b26 8%, #302925 90%, #171310);
  display: flex;
  align-items: center;
  padding-block: 4cqw;
  gap: 5cqw;
  flex-direction: column;
  color: var(--cover-light);
}
.spine svg { width: 5cqw; height: 5cqw; }
.spine strong { writing-mode: vertical-rl; font-size: 7cqw; letter-spacing: -.06em; color: var(--cover-light); }
.spine span { margin-top: auto; writing-mode: vertical-rl; font: 2.6cqw var(--font-mono); }
.top {
  inset: 0 0 auto;
  height: var(--depth);
  transform-origin: top;
  transform: translateY(calc(var(--height) / 2)) var(--pose)
    translateY(calc(var(--height) / -2)) rotateX(90deg) translateY(-100%);
  background: linear-gradient(0deg, var(--cover-light), var(--cover-shade));
  box-shadow: inset 0 0 1px 1px #ab62173a;
  border-left: 1.2cqw solid #49413a;
}
.imprint {
  position: absolute;
  inset: auto 8% 0;
  height: 16%;
  display: flex;
  align-items: center;
  gap: 1.3cqw;
  color: #fff4d6;
  animation: imprint-in .26s ease-out;
}
.imprint .platform-icon { width: 4cqw !important; height: 4cqw !important; }
.imprint b { font-size: 3.1cqw; font-weight: 560; }
.imprint span { font: 2.1cqw var(--font-mono); opacity: .8; }
.imprint i {
  width: 11cqw;
  height: 4cqw;
  margin-left: auto;
  background: repeating-linear-gradient(90deg, currentColor 0 .3cqw, transparent .3cqw .6cqw, currentColor .6cqw .8cqw, transparent .8cqw 1.4cqw, currentColor 1.4cqw 2cqw, transparent 2cqw 2.2cqw);
}
@keyframes imprint-in { from { transform: translateY(8%); opacity: .3; } }
@media (prefers-reduced-motion: reduce) {
  .box { --angle: 29deg; }
  .cover, .spine, .top { transition: none; }
  .imprint { animation: none; }
}
</style>
