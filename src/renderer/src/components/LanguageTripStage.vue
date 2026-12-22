<script setup lang="ts">
import { computed } from 'vue'
import type { LocaleId } from '../../../shared/i18n'
import type { AppearanceMode } from '../appearance'

import jaBackLight from '../assets/language-trips/ja-back-light.webp'
import jaFrontLight from '../assets/language-trips/ja-front-light.webp'
import jaBackDark from '../assets/language-trips/ja-back-dark.webp'
import jaFrontDark from '../assets/language-trips/ja-front-dark.webp'

import zhBackLight from '../assets/language-trips/zh-back-light.webp'
import zhFrontLight from '../assets/language-trips/zh-front-light.webp'
import zhBackDark from '../assets/language-trips/zh-back-dark.webp'
import zhFrontDark from '../assets/language-trips/zh-front-dark.webp'

import enBackLight from '../assets/language-trips/en-back-light.webp'
import enFrontLight from '../assets/language-trips/en-front-light.webp'
import enBackDark from '../assets/language-trips/en-back-dark.webp'
import enFrontDark from '../assets/language-trips/en-front-dark.webp'

import koBackLight from '../assets/language-trips/ko-back-light.webp'
import koFrontLight from '../assets/language-trips/ko-front-light.webp'
import koBackDark from '../assets/language-trips/ko-back-dark.webp'
import koFrontDark from '../assets/language-trips/ko-front-dark.webp'

export interface LanguageTripState {
  id: number
  locale: LocaleId
}

const props = defineProps<{
  trip: LanguageTripState | null
  theme: AppearanceMode
  maxHeight: number
}>()

const SCENE_ASSETS: Record<LocaleId, Record<AppearanceMode, { back: string; front: string }>> = {
  ja: {
    light: { back: jaBackLight, front: jaFrontLight },
    dark: { back: jaBackDark, front: jaFrontDark },
  },
  'zh-CN': {
    light: { back: zhBackLight, front: zhFrontLight },
    dark: { back: zhBackDark, front: zhFrontDark },
  },
  en: {
    light: { back: enBackLight, front: enFrontLight },
    dark: { back: enBackDark, front: enFrontDark },
  },
  ko: {
    light: { back: koBackLight, front: koFrontLight },
    dark: { back: koBackDark, front: koFrontDark },
  },
}

const activeAssets = computed(() => {
  if (!props.trip) return null
  return SCENE_ASSETS[props.trip.locale][props.theme]
})
</script>

<template>
  <div
    v-if="trip && activeAssets"
    :key="trip.id"
    class="language-trip-stage"
    :data-locale="trip.locale"
    :data-trip-theme="theme"
    :style="{ '--trip-stage-height': `${maxHeight}px` }"
    aria-hidden="true"
  >
    <!-- Ambient sky elements (delicate SVG shapes, crisp on pure background) -->
    <div v-if="trip.locale === 'zh-CN'" class="language-trip-ambient">
      <svg v-for="n in 7" :key="n" class="trip-star-svg" :class="`trip-star-${n}`" viewBox="0 0 16 16" fill="none">
        <defs v-if="n === 1">
          <radialGradient id="kona-trip-star-fill" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stop-color="#fff9d6" />
            <stop offset="55%" stop-color="#f5c451" />
            <stop offset="100%" stop-color="#d9941e" />
          </radialGradient>
        </defs>
        <path
          d="M8 0.8 C8.55 4.8 11.2 7.45 15.2 8 C11.2 8.55 8.55 11.2 8 15.2 C7.45 11.2 4.8 8.55 0.8 8 C4.8 7.45 7.45 4.8 8 0.8 Z"
          fill="url(#kona-trip-star-fill)"
        />
      </svg>
    </div>

    <div v-else-if="trip.locale === 'ja'" class="language-trip-ambient">
      <svg v-for="n in 8" :key="n" class="trip-petal-svg" :class="`trip-petal-${n}`" viewBox="0 0 12 9" fill="none">
        <defs v-if="n === 1">
          <linearGradient id="kona-trip-petal-grad" x1="0" y1="0" x2="12" y2="9" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fde4ec" />
            <stop offset="100%" stop-color="#f193b0" />
          </linearGradient>
        </defs>
        <path d="M1.2 4.6 C2.8 1.2 6.8 0.4 10.6 2.8 C9.2 4.4 9.2 4.9 10.4 6.5 C6.8 8.6 2.8 7.8 1.2 4.6 Z" fill="url(#kona-trip-petal-grad)" />
      </svg>
    </div>

    <div v-else-if="trip.locale === 'en'" class="language-trip-ambient">
      <svg class="trip-birds-svg" viewBox="0 0 320 56" fill="none">
        <path class="trip-bird" d="M38 26 C42 22.2 46 22.2 48.5 25 C51 22.2 55 22.2 59 25.5 C55 24 51.5 24.4 48.5 26.8 C45.5 24.4 42 24.2 38 26 Z" />
        <path class="trip-bird" d="M68 15 C71 12.2 74 12.2 76 14.3 C78 12.2 81 12.2 84 14.6 C81 13.5 78.3 13.8 76 15.6 C73.7 13.8 71 13.7 68 15 Z" opacity="0.78" />
        <path class="trip-bird" d="M98 31 C100.8 28.5 103.5 28.5 105.2 30.3 C107 28.5 109.8 28.5 112.5 30.6 C109.8 29.6 107.2 29.9 105.2 31.5 C103.2 29.9 100.8 29.8 98 31 Z" opacity="0.72" />
        <path class="trip-bird" d="M142 18 C145.2 15 148.4 15 150.5 17.2 C152.6 15 155.8 15 159 17.6 C155.8 16.4 152.8 16.7 150.5 18.6 C148.2 16.7 145.2 16.6 142 18 Z" opacity="0.86" />
        <path class="trip-bird" d="M174 28 C176.2 26 178.4 26 179.8 27.4 C181.2 26 183.4 26 185.6 27.7 C183.4 26.9 181.4 27.1 179.8 28.4 C178.2 27.1 176.2 27 174 28 Z" opacity="0.62" />
      </svg>
    </div>

    <div v-else-if="trip.locale === 'ko'" class="language-trip-ambient">
      <!-- Drifting Seoul golden ginkgo leaves (은행잎) -->
      <svg v-for="n in 6" :key="n" class="trip-ginkgo-svg" :class="`trip-ginkgo-${n}`" viewBox="0 0 16 16" fill="none">
        <defs v-if="n === 1">
          <linearGradient id="kona-trip-ginkgo-gold" x1="2" y1="1" x2="14" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fde68a" />
            <stop offset="55%" stop-color="#f5be3b" />
            <stop offset="100%" stop-color="#d48814" />
          </linearGradient>
          <linearGradient id="kona-trip-ginkgo-amber" x1="2" y1="1" x2="14" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fca5a5" />
            <stop offset="55%" stop-color="#e35644" />
            <stop offset="100%" stop-color="#b53124" />
          </linearGradient>
        </defs>
        <!-- Classic notched fan-shaped ginkgo leaf blade + slender petiole -->
        <path
          d="M8 11.4 C4.6 10.6 1.8 7.8 2.2 4.4 C3.4 2.8 5.6 2.2 7.3 3.4 L8 5.2 L8.7 3.4 C10.4 2.2 12.6 2.8 13.8 4.4 C14.2 7.8 11.4 10.6 8 11.4 Z"
          :fill="n === 2 || n === 5 ? 'url(#kona-trip-ginkgo-amber)' : 'url(#kona-trip-ginkgo-gold)'"
        />
        <path d="M8 11.2 L8 14.8" stroke="#b47616" stroke-width="0.9" stroke-linecap="round" />
      </svg>
    </div>

    <!-- High-fidelity 2-layer parallax landmark diorama rising cleanly from the card rim -->
    <div class="language-trip-landmarks">
      <div class="trip-diorama-frame">
        <img
          class="trip-layer-img trip-layer-back"
          :src="activeAssets.back"
          alt=""
          draggable="false"
          decoding="sync"
        />
        <img
          class="trip-layer-img trip-layer-front"
          :src="activeAssets.front"
          alt=""
          draggable="false"
          decoding="sync"
        />

        <!-- Animated Namsan Cable Car overlaid precisely onto the Seoul diorama -->
        <svg v-if="trip.locale === 'ko'" class="trip-diorama-overlay trip-layer-front" viewBox="0 0 380 116" fill="none">
          <path d="M214 96 L216 86 L218 96" stroke="var(--trip-wire)" stroke-width="1" fill="none" />
          <line x1="216" y1="86" x2="275" y2="63.5" stroke="var(--trip-wire)" stroke-width="1" />
          <g class="trip-cable-car">
            <line x1="236" y1="78.4" x2="236" y2="82.6" stroke="var(--trip-wire)" stroke-width="1" />
            <rect x="230.2" y="82.2" width="11.6" height="6.8" rx="1.8" fill="#d9453a" />
            <rect x="231.6" y="83.6" width="8.8" height="2.7" rx="0.7" fill="var(--trip-window-lit)" />
            <line x1="230.2" y1="87.2" x2="241.8" y2="87.2" stroke="#f8fafc" stroke-width="0.9" />
          </g>
        </svg>
      </div>
    </div>

    <!-- Crisp horizon lane resting dead-flush on the settings card's top border -->
    <div class="language-trip-horizon" />

    <!-- Moving transport riding smoothly along the horizon lane -->
    <div class="language-trip-vehicles">
      <!-- zh-CN: Harmony CRH380A High-Speed Bullet Train (和谐号) -->
      <svg v-if="trip.locale === 'zh-CN'" class="trip-vehicle trip-train-zh" viewBox="0 0 186 18" fill="none">
        <defs>
          <linearGradient id="kona-train-body" x1="0" y1="2" x2="0" y2="15" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="var(--trip-train-hi)" />
            <stop offset="55%" stop-color="var(--trip-train-hi)" />
            <stop offset="100%" stop-color="var(--trip-train-lo)" />
          </linearGradient>
          <linearGradient id="kona-zh-beam" x1="160" y1="12" x2="185" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fef08a" stop-opacity="0.72" />
            <stop offset="100%" stop-color="#fef08a" stop-opacity="0" />
          </linearGradient>
        </defs>
        <polygon class="trip-headlight-beam" points="161,11.6 185,8.2 185,15.5 161,13.1" fill="url(#kona-zh-beam)" />
        <ellipse cx="84" cy="16.2" rx="78" ry="1.3" fill="rgba(0,0,0,0.22)" />
        <!-- Roof pantograph -->
        <path d="M56 2.5 L60.5 0.9 L64.5 2.5 M58.5 0.9 H62.8" stroke="var(--trip-train-edge)" stroke-width="0.7" stroke-linecap="round" />
        <!-- Iconic CRH380A sleek spear-point aerodynamic nose -->
        <path d="M3 15 V5.2 C3 3.5 4.4 2.4 6.2 2.4 H124 C138 2.4 151 6.2 165.6 12.6 C166.5 13 166.2 15 164.8 15 Z" fill="url(#kona-train-body)" stroke="var(--trip-train-edge)" stroke-width="0.65" />
        <!-- Crisp metallic roof highlight -->
        <path d="M6.5 3.1 H124 C134 3.1 143 5.2 151 8.1" stroke="rgba(255,255,255,0.72)" stroke-width="0.75" stroke-linecap="round" />
        <!-- Continuous dark-tinted window ribbon flowing into pointed cockpit visor -->
        <path d="M7 4.9 H125 C132 4.9 138.5 6.4 144.2 8.8 H7 Z" fill="#223044" />
        <g class="trip-cabin-lit" fill="#223044">
          <rect x="11" y="5.7" width="10.5" height="2" rx="0.5" />
          <rect x="25" y="5.7" width="10.5" height="2" rx="0.5" />
          <rect x="48" y="5.7" width="10.5" height="2" rx="0.5" />
          <rect x="62" y="5.7" width="10.5" height="2" rx="0.5" />
          <rect x="76" y="5.7" width="10.5" height="2" rx="0.5" />
          <rect x="98" y="5.7" width="10.5" height="2" rx="0.5" />
          <rect x="112" y="5.7" width="10.5" height="2" rx="0.5" />
        </g>
        <!-- Signature Harmony cobalt-blue tapering waist stripe -->
        <path d="M3 9.7 H147 C153 9.7 158.5 11.1 163.2 13.1 H3 Z" fill="#1764c0" />
        <path d="M3 12.6 H162.5" stroke="#60a5fa" stroke-width="0.65" opacity="0.75" />
        <!-- Carriage coupler seams & lower bogie skirt -->
        <path d="M44 2.8 V14.6 M92 2.8 V14.6" stroke="var(--trip-train-edge)" stroke-width="0.6" />
        <path d="M3 13.9 H164.5" stroke="var(--trip-train-edge)" stroke-width="0.9" />
        <!-- Tiny CRH red emblem mark + warm headlight -->
        <rect x="132" y="10.6" width="4.2" height="1.1" rx="0.4" fill="#ef4444" />
        <circle class="trip-headlight" cx="161.2" cy="12.2" r="1.3" fill="#fef08a" />
      </svg>

      <!-- ja: Vintage Enoden Green & Cream Electric Train (江之电) -->
      <svg v-else-if="trip.locale === 'ja'" class="trip-vehicle trip-tram-ja" viewBox="0 0 148 22" fill="none">
        <defs>
          <linearGradient id="kona-enoden-cream" x1="0" y1="6" x2="0" y2="14" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="var(--trip-enoden-cream-hi)" />
            <stop offset="100%" stop-color="var(--trip-enoden-cream-lo)" />
          </linearGradient>
          <linearGradient id="kona-enoden-green" x1="0" y1="12" x2="0" y2="18.5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#296e49" />
            <stop offset="100%" stop-color="#194a30" />
          </linearGradient>
          <linearGradient id="kona-ja-beam" x1="125" y1="7.5" x2="147" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fef08a" stop-opacity="0.7" />
            <stop offset="100%" stop-color="#fef08a" stop-opacity="0" />
          </linearGradient>
        </defs>
        <polygon class="trip-headlight-beam" points="125.5,6.8 147,5.2 147,16.8 125.5,8.2" fill="url(#kona-ja-beam)" />
        <!-- Rail contact shadow -->
        <ellipse cx="66" cy="20.2" rx="60" ry="1.2" fill="rgba(0,0,0,0.22)" />
        <!-- Classic diamond roof pantographs -->
        <path d="M27 6.2 L31.5 3.6 L28.2 1.8 H35.2 L31.8 3.6 L36.2 6.2" stroke="var(--trip-train-edge)" stroke-width="0.75" stroke-linejoin="round" fill="none" />
        <path d="M88 6.2 L92.5 3.6 L89.2 1.8 H96.2 L92.8 3.6 L97.2 6.2" stroke="var(--trip-train-edge)" stroke-width="0.75" stroke-linejoin="round" fill="none" />
        <!-- Roof ventilators & rounded roof shells -->
        <rect x="13" y="4.8" width="5" height="1.4" rx="0.5" fill="#94a3b8" />
        <rect x="44" y="4.8" width="5" height="1.4" rx="0.5" fill="#94a3b8" />
        <rect x="75" y="4.8" width="5" height="1.4" rx="0.5" fill="#94a3b8" />
        <rect x="106" y="4.8" width="5" height="1.4" rx="0.5" fill="#94a3b8" />

        <!-- Articulated gangway connector between the two vintage cars -->
        <rect x="61.5" y="7.2" width="5" height="10.4" rx="0.6" fill="#2c3440" />
        <line x1="63.2" y1="7.4" x2="63.2" y2="17.4" stroke="rgba(255,255,255,0.16)" stroke-width="0.6" />
        <line x1="65" y1="7.4" x2="65" y2="17.4" stroke="rgba(255,255,255,0.16)" stroke-width="0.6" />

        <!-- Rear Car (x=4..62) -->
        <path d="M4 17.8 V8.2 C4 6.6 5.4 5.8 7.5 5.8 H60.5 C61.5 5.8 62 6.4 62 7.2 V17.8 Z" fill="url(#kona-enoden-cream)" stroke="var(--trip-train-edge)" stroke-width="0.55" />
        <path d="M4.2 7.4 C4.6 6.4 5.8 5.8 7.5 5.8 H60.5 C61.4 5.8 62 6.3 62 7.2 V7.6 H4.2 Z" fill="#cbd5e1" />
        <rect x="4" y="13.1" width="58" height="4.7" fill="url(#kona-enoden-green)" />
        <line x1="4.4" y1="13.1" x2="61.6" y2="13.1" stroke="#f7e39c" stroke-width="0.7" />
        <!-- Rear Car Windows -->
        <g fill="var(--trip-train-window)" stroke="var(--trip-enoden-win-frame)" stroke-width="0.45">
          <rect x="7.2" y="8.4" width="5.2" height="3.8" rx="0.8" />
          <rect x="14.5" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="22.8" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="31.2" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="39.5" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="47.8" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="55.6" y="8.4" width="4.4" height="3.8" rx="0.8" />
        </g>

        <!-- Front Car (x=66..126) -->
        <path d="M66 17.8 V7.2 C66 6.4 66.6 5.8 67.5 5.8 H120.5 C123.6 5.8 125.6 7.4 126 10.2 L126.4 17.8 Z" fill="url(#kona-enoden-cream)" stroke="var(--trip-train-edge)" stroke-width="0.55" />
        <path d="M66 7.2 C66 6.4 66.6 5.8 67.5 5.8 H120.5 C122.8 5.8 124.5 6.6 125.3 7.6 H66 Z" fill="#cbd5e1" />
        <path d="M66 13.1 H126.1 L126.4 17.8 H66 Z" fill="url(#kona-enoden-green)" />
        <line x1="66.4" y1="13.1" x2="125.8" y2="13.1" stroke="#f7e39c" stroke-width="0.7" />
        <!-- Front Car Windows & curved cab windshield -->
        <g fill="var(--trip-train-window)" stroke="var(--trip-enoden-win-frame)" stroke-width="0.45">
          <rect x="68.5" y="8.4" width="5.2" height="3.8" rx="0.8" />
          <rect x="75.8" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="84.2" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="92.5" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="100.8" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <rect x="109.2" y="8.4" width="6.2" height="3.8" rx="0.8" />
          <path d="M117.5 8.4 H122.4 C123.7 8.4 124.6 9.3 124.8 10.6 L125 12.2 H117.5 Z" />
        </g>
        <!-- Vintage brass roof headlamp & front destination plaque -->
        <circle class="trip-headlight" cx="125.2" cy="7.4" r="1.45" fill="#fef08a" stroke="#926b1e" stroke-width="0.45" />
        <circle cx="125.6" cy="15.2" r="0.85" fill="#ef4444" />

        <!-- Steel bogies & wheels -->
        <g fill="#262e3a">
          <rect x="10" y="17.7" width="14" height="1.5" rx="0.5" />
          <rect x="44" y="17.7" width="14" height="1.5" rx="0.5" />
          <rect x="72" y="17.7" width="14" height="1.5" rx="0.5" />
          <rect x="106" y="17.7" width="14" height="1.5" rx="0.5" />
          <circle cx="13.2" cy="19.2" r="1.35" />
          <circle cx="20.8" cy="19.2" r="1.35" />
          <circle cx="47.2" cy="19.2" r="1.35" />
          <circle cx="54.8" cy="19.2" r="1.35" />
          <circle cx="75.2" cy="19.2" r="1.35" />
          <circle cx="82.8" cy="19.2" r="1.35" />
          <circle cx="109.2" cy="19.2" r="1.35" />
          <circle cx="116.8" cy="19.2" r="1.35" />
        </g>
      </svg>

      <!-- en: Two detailed NYC Yellow Cabs with night headlight beams -->
      <template v-else-if="trip.locale === 'en'">
        <svg v-for="n in 2" :key="n" class="trip-vehicle trip-cab" :class="`trip-cab-${n}`" viewBox="0 0 58 17" fill="none">
          <defs v-if="n === 1">
            <linearGradient id="kona-cab-beam" x1="39" y1="10.5" x2="57" y2="11.5" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#fef08a" stop-opacity="0.72" />
              <stop offset="100%" stop-color="#fef08a" stop-opacity="0" />
            </linearGradient>
          </defs>
          <polygon class="trip-headlight-beam" points="39,10 57,7.5 57,14.5 39,11.6" fill="url(#kona-cab-beam)" />
          <ellipse cx="21" cy="15.2" rx="17" ry="1.3" fill="rgba(0,0,0,0.28)" />
          <rect x="16.5" y="1.6" width="6.2" height="2.2" rx="0.6" fill="#fef3c7" stroke="#b45309" stroke-width="0.55" />
          <path d="M3.5 13 V9.4 L9.2 8.2 L13.4 4.2 H26.2 L30.8 8.2 L37.6 9.2 C38.9 9.5 39.6 10.4 39.6 11.6 V13 Z" fill="#f5b700" stroke="#bd8600" stroke-width="0.6" />
          <path d="M13.8 4.8 H25.8" stroke="#fde68a" stroke-width="0.7" opacity="0.85" />
          <path d="M7.5 10.6 H35" stroke="#1f2937" stroke-width="0.9" stroke-dasharray="1.8 1.8" opacity="0.6" />
          <path d="M14.3 5.2 H25.2 L28.8 8.4 H11.2 Z" fill="#283548" />
          <path d="M14.8 5.7 H18.8 L17.6 7.8 H12.8 Z" fill="rgba(255,255,255,0.18)" />
          <line x1="19.8" y1="5.2" x2="19.8" y2="8.4" stroke="#f5b700" stroke-width="1" />
          <circle cx="11" cy="13.2" r="2.7" fill="#1e242d" />
          <circle cx="11" cy="13.2" r="1.15" fill="#cbd5e1" />
          <circle cx="31" cy="13.2" r="2.7" fill="#1e242d" />
          <circle cx="31" cy="13.2" r="1.15" fill="#cbd5e1" />
          <circle class="trip-headlight" cx="38.8" cy="10.6" r="1.15" fill="#fef08a" />
          <rect x="3.5" y="10" width="1.2" height="1.8" rx="0.4" fill="#ef4444" />
        </svg>
      </template>

      <!-- ko: Han River Cruise Ferry with water reflection & bow beam -->
      <svg v-else-if="trip.locale === 'ko'" class="trip-vehicle trip-ferry-ko" viewBox="0 0 88 20" fill="none">
        <defs>
          <linearGradient id="kona-ferry-beam" x1="66" y1="12" x2="87" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fef08a" stop-opacity="0.62" />
            <stop offset="100%" stop-color="#fef08a" stop-opacity="0" />
          </linearGradient>
        </defs>
        <polygon class="trip-headlight-beam" points="67,11.6 87,9 87,15.8 67,13.2" fill="url(#kona-ferry-beam)" />
        <!-- Waterline shimmer & trailing wake -->
        <path d="M1 16.2 H15 M5 14.4 H16 M9 17.5 H19" stroke="rgba(255,255,255,0.72)" stroke-width="1" stroke-linecap="round" />
        <ellipse cx="42" cy="17.2" rx="26" ry="1.4" fill="rgba(147,197,253,0.34)" />
        <line x1="36" y1="2.2" x2="36" y2="6.2" stroke="var(--trip-train-edge)" stroke-width="0.9" />
        <line x1="34" y1="3.6" x2="38" y2="3.6" stroke="var(--trip-train-edge)" stroke-width="0.8" />
        <path d="M24 6.2 H49 L54 9.5 H22 Z" fill="var(--trip-train-hi)" stroke="var(--trip-train-edge)" stroke-width="0.6" />
        <rect x="27" y="7.1" width="19" height="1.7" rx="0.5" fill="var(--trip-train-window)" />
        <path d="M17 9.4 H60 L69.5 12.2 L66 15.8 H18 Z" fill="var(--trip-train-hi)" stroke="var(--trip-train-edge)" stroke-width="0.6" />
        <path d="M18 13.4 H68 L66 15.8 H18 Z" fill="#1d4ed8" />
        <g fill="var(--trip-train-window)">
          <rect x="21" y="10.4" width="6.5" height="1.9" rx="0.4" />
          <rect x="30" y="10.4" width="6.5" height="1.9" rx="0.4" />
          <rect x="39" y="10.4" width="6.5" height="1.9" rx="0.4" />
          <rect x="48" y="10.4" width="6.5" height="1.9" rx="0.4" />
        </g>
        <circle class="trip-headlight" cx="66.5" cy="12.3" r="1.1" fill="#fef08a" />
      </svg>
    </div>
  </div>
</template>

<style scoped>
.language-trip-stage {
  --trip-window-lit: #f8fafc;
  --trip-wire: rgba(71, 85, 105, 0.48);
  --trip-train-hi: #ffffff;
  --trip-train-lo: #e5ebf2;
  --trip-train-edge: rgba(15, 23, 42, 0.18);
  --trip-train-window: #334155;
  --trip-enoden-cream-hi: #fbf0c4;
  --trip-enoden-cream-lo: #edd17a;
  --trip-enoden-win-frame: rgba(30, 41, 59, 0.25);
  --trip-bird-color: rgba(71, 85, 105, 0.56);

  position: absolute;
  left: 10px;
  right: 10px;
  bottom: calc(100% - 1px);
  height: var(--trip-stage-height, 116px);
  z-index: 3;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  animation: trip-stage-lifecycle 3750ms ease both;
}

.language-trip-stage[data-trip-theme='dark'] {
  --trip-window-lit: #fde08d;
  --trip-wire: rgba(203, 213, 225, 0.42);
  --trip-train-hi: #eef2f7;
  --trip-train-lo: #cbd5e1;
  --trip-train-edge: rgba(255, 255, 255, 0.24);
  --trip-train-window: #fde68a;
  --trip-enoden-cream-hi: #b8a572;
  --trip-enoden-cream-lo: #948254;
  --trip-enoden-win-frame: rgba(18, 24, 34, 0.62);
  --trip-bird-color: rgba(203, 213, 225, 0.52);
}

.trip-headlight-beam {
  opacity: 0;
}

.language-trip-stage[data-trip-theme='dark'] .trip-headlight-beam {
  opacity: 0.92;
}

.language-trip-stage[data-trip-theme='dark'] .trip-cabin-lit rect {
  fill: #fde68a;
  opacity: 0.88;
}

.language-trip-stage[data-trip-theme='dark'] .trip-headlight {
  filter: drop-shadow(0 0 3.5px currentColor);
}

.language-trip-stage[data-trip-theme='dark'] .trip-star-svg {
  filter: drop-shadow(0 0 5px rgba(253, 224, 141, 0.72));
}

.language-trip-landmarks {
  position: absolute;
  right: 4px;
  bottom: 2px;
  height: calc(100% - 2px);
  max-width: 78%;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(to right, transparent 0%, #000 10%, #000 98%, transparent 100%);
  mask-image: linear-gradient(to right, transparent 0%, #000 10%, #000 98%, transparent 100%);
}

.trip-diorama-frame {
  position: relative;
  height: 100%;
  aspect-ratio: 380 / 116;
  max-width: 100%;
}

.trip-layer-img,
.trip-diorama-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: right bottom;
  will-change: transform, opacity;
}

.trip-layer-back {
  animation: trip-back-popup 3750ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.trip-layer-front {
  animation: trip-front-popup 3750ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.trip-cable-car {
  animation: trip-cable-car-climb 3100ms cubic-bezier(0.32, 0.06, 0.25, 1) 200ms both;
}

/* Crisp horizon strip flush on top of .settings-card's top border */
.language-trip-horizon {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 4px;
  -webkit-mask-image: linear-gradient(to right, transparent 0%, transparent 12%, #000 22%, #000 97%, transparent 100%);
  mask-image: linear-gradient(to right, transparent 0%, transparent 12%, #000 22%, #000 97%, transparent 100%);
  animation: trip-horizon-wipe 3750ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.language-trip-stage[data-locale='zh-CN'] .language-trip-horizon {
  background: linear-gradient(to bottom, rgba(148, 163, 184, 0.58), rgba(100, 116, 139, 0.28));
}

.language-trip-stage[data-locale='ja'] .language-trip-horizon {
  background:
    linear-gradient(to bottom, rgba(148, 163, 184, 0.56) 0 1.2px, transparent 1.2px),
    repeating-linear-gradient(to right, rgba(120, 96, 76, 0.52) 0 4px, rgba(120, 96, 76, 0.14) 4px 10px);
}

.language-trip-stage[data-locale='en'] .language-trip-horizon {
  height: 4.5px;
  background:
    repeating-linear-gradient(to right, rgba(254, 240, 138, 0.65) 0 9px, transparent 9px 18px) center / 100% 1px no-repeat,
    rgba(64, 75, 92, 0.58);
}

.language-trip-stage[data-locale='ko'] .language-trip-horizon {
  height: 5px;
  background:
    repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.28) 0 12px, transparent 12px 28px) 0 1px / 100% 1px no-repeat,
    linear-gradient(90deg, rgba(96, 165, 250, 0.22), rgba(59, 130, 246, 0.56) 48%, rgba(147, 197, 253, 0.46));
}

/* Vehicles riding smoothly along the top rim */
.language-trip-vehicles {
  position: absolute;
  inset: 0;
  container-type: inline-size;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(to right, transparent 0%, transparent 15%, #000 24%, #000 96%, transparent 100%);
  mask-image: linear-gradient(to right, transparent 0%, transparent 15%, #000 24%, #000 96%, transparent 100%);
}

.trip-vehicle {
  position: absolute;
  bottom: 2.5px;
  left: 0;
  will-change: transform, opacity;
}

.trip-train-zh {
  width: 168px;
  height: 16.5px;
  animation: trip-train-glide 3050ms cubic-bezier(0.24, 0.08, 0.24, 1) 120ms both;
}

.trip-tram-ja {
  width: 138px;
  height: 20.5px;
  bottom: 2px;
  animation: trip-tram-glide 3150ms cubic-bezier(0.24, 0.08, 0.24, 1) 140ms both;
}

.trip-cab {
  width: 52px;
  height: 15px;
  bottom: 2px;
}

.trip-cab-1 {
  animation: trip-cab-drive 2850ms cubic-bezier(0.22, 0.08, 0.26, 1) 150ms both;
}

.trip-cab-2 {
  animation: trip-cab-drive 3000ms cubic-bezier(0.22, 0.08, 0.26, 1) 560ms both;
}

.trip-ferry-ko {
  width: 78px;
  height: 18px;
  bottom: 2px;
  animation: trip-ferry-sail 3200ms cubic-bezier(0.24, 0.08, 0.24, 1) 160ms both;
}

/* Ambient sky details (clear of left heading text, soft top fade prevents clipping) */
.language-trip-ambient {
  position: absolute;
  inset: 0;
  overflow: hidden;
  -webkit-mask-image:
    linear-gradient(to right, transparent 0%, transparent 20%, #000 32%, #000 100%),
    linear-gradient(to bottom, transparent 0%, #000 18%, #000 100%);
  -webkit-mask-composite: source-in;
  mask-image:
    linear-gradient(to right, transparent 0%, transparent 20%, #000 32%, #000 100%),
    linear-gradient(to bottom, transparent 0%, #000 18%, #000 100%);
  mask-composite: intersect;
}

.trip-star-svg {
  position: absolute;
  will-change: transform, opacity;
  filter: drop-shadow(0 0 3px rgba(234, 179, 8, 0.35));
  animation: trip-star-twinkle 3250ms ease-in-out both;
}

.trip-star-1 { left: 29%; top: 26%; width: 11px; height: 11px; animation-delay: 80ms; }
.trip-star-2 { left: 37%; top: 14%; width: 7px; height: 7px; animation-delay: 320ms; }
.trip-star-3 { left: 45%; top: 28%; width: 13px; height: 13px; animation-delay: 160ms; }
.trip-star-4 { left: 54%; top: 16%; width: 8.5px; height: 8.5px; animation-delay: 460ms; }
.trip-star-5 { left: 63%; top: 24%; width: 10px; height: 10px; animation-delay: 240ms; }
.trip-star-6 { left: 72%; top: 12%; width: 11.5px; height: 11.5px; animation-delay: 120ms; }
.trip-star-7 { left: 90%; top: 20%; width: 9px; height: 9px; animation-delay: 380ms; }

.trip-petal-svg {
  position: absolute;
  top: -8px;
  width: 9px;
  height: 7px;
  will-change: transform, opacity;
  animation: trip-petal-drift 3150ms ease-in-out both;
}

.trip-petal-1 { left: 28%; animation-delay: 60ms; }
.trip-petal-2 { left: 38%; animation-delay: 320ms; width: 7.5px; }
.trip-petal-3 { left: 48%; animation-delay: 140ms; }
.trip-petal-4 { left: 58%; animation-delay: 480ms; width: 8px; }
.trip-petal-5 { left: 66%; animation-delay: 200ms; }
.trip-petal-6 { left: 75%; animation-delay: 580ms; width: 7px; }
.trip-petal-7 { left: 34%; animation-delay: 760ms; width: 7px; }
.trip-petal-8 { left: 84%; animation-delay: 380ms; width: 8px; }

.trip-birds-svg {
  position: absolute;
  top: 8px;
  left: 26%;
  width: 280px;
  height: 48px;
  fill: var(--trip-bird-color);
  animation: trip-birds-glide 3350ms ease-out both;
}

.trip-ginkgo-svg {
  position: absolute;
  top: -10px;
  width: 11.5px;
  height: 11.5px;
  will-change: transform, opacity;
  animation: trip-ginkgo-flutter 3350ms ease-in-out both;
}

.trip-ginkgo-1 { left: 29%; animation-delay: 80ms; }
.trip-ginkgo-2 { left: 41%; animation-delay: 360ms; width: 10px; height: 10px; }
.trip-ginkgo-3 { left: 52%; animation-delay: 160ms; width: 12px; height: 12px; }
.trip-ginkgo-4 { left: 63%; animation-delay: 500ms; width: 9.5px; height: 9.5px; }
.trip-ginkgo-5 { left: 74%; animation-delay: 240ms; width: 10.5px; height: 10.5px; }
.trip-ginkgo-6 { left: 36%; animation-delay: 720ms; width: 9.5px; height: 9.5px; }

@keyframes trip-stage-lifecycle {
  0% { opacity: 0; }
  4% { opacity: 1; }
  94% { opacity: 1; }
  100% { opacity: 0; }
}

@keyframes trip-front-popup {
  0% {
    opacity: 0;
    transform: translateY(108%);
  }
  13% {
    opacity: 1;
    transform: translateY(0);
  }
  84% {
    opacity: 1;
    transform: translateY(0);
  }
  98% {
    opacity: 0.72;
    transform: translateY(108%);
  }
  100% {
    opacity: 0;
    transform: translateY(108%);
  }
}

@keyframes trip-back-popup {
  0%, 3% {
    opacity: 0;
    transform: translateY(108%);
  }
  18% {
    opacity: 1;
    transform: translateY(0);
  }
  81% {
    opacity: 1;
    transform: translateY(0);
  }
  95% {
    opacity: 0.55;
    transform: translateY(108%);
  }
  100% {
    opacity: 0;
    transform: translateY(108%);
  }
}

@keyframes trip-horizon-wipe {
  0% {
    opacity: 0;
    clip-path: inset(0 100% 0 0);
  }
  14% {
    opacity: 1;
    clip-path: inset(0 0 0 0);
  }
  81% {
    opacity: 1;
    clip-path: inset(0 0 0 0);
  }
  100% {
    opacity: 0;
    clip-path: inset(0 0 0 100%);
  }
}

@keyframes trip-train-glide {
  0% {
    opacity: 0;
    transform: translateX(calc(12cqi - 152px));
  }
  10% {
    opacity: 1;
  }
  88% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translateX(calc(100cqi + 24px));
  }
}

@keyframes trip-tram-glide {
  0% {
    opacity: 0;
    transform: translateX(calc(12cqi - 126px));
  }
  10% {
    opacity: 1;
  }
  88% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translateX(calc(100cqi + 24px));
  }
}

@keyframes trip-cab-drive {
  0% {
    opacity: 0;
    transform: translateX(calc(14cqi - 40px));
  }
  10% {
    opacity: 1;
  }
  88% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translateX(calc(100cqi + 20px));
  }
}

@keyframes trip-ferry-sail {
  0% {
    opacity: 0;
    transform: translateX(calc(14cqi - 66px));
  }
  12% {
    opacity: 1;
  }
  86% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translateX(calc(100cqi + 20px));
  }
}

@keyframes trip-cable-car-climb {
  0% {
    transform: translate(0, 0);
  }
  100% {
    transform: translate(25px, -9.2px);
  }
}

@keyframes trip-star-twinkle {
  0% {
    opacity: 0;
    transform: translateY(6px) scale(0.45) rotate(-18deg);
  }
  18% {
    opacity: 0.96;
    transform: translateY(0) scale(1.06) rotate(0deg);
  }
  42% {
    opacity: 0.56;
    transform: translateY(-2px) scale(0.8) rotate(8deg);
  }
  68% {
    opacity: 0.98;
    transform: translateY(-4px) scale(1.08) rotate(14deg);
  }
  100% {
    opacity: 0;
    transform: translateY(-8px) scale(0.55) rotate(24deg);
  }
}

@keyframes trip-petal-drift {
  0% {
    opacity: 0;
    transform: translate(0, 0) rotate(0deg);
  }
  14% {
    opacity: 0.9;
  }
  76% {
    opacity: 0.78;
  }
  100% {
    opacity: 0;
    transform: translate(48px, 92px) rotate(165deg);
  }
}

@keyframes trip-ginkgo-flutter {
  0% {
    opacity: 0;
    transform: translate(0, 0) rotate(-25deg);
  }
  14% {
    opacity: 0.92;
  }
  38% {
    transform: translate(20px, 32px) rotate(22deg);
  }
  64% {
    opacity: 0.84;
    transform: translate(10px, 60px) rotate(-18deg);
  }
  100% {
    opacity: 0;
    transform: translate(32px, 94px) rotate(36deg);
  }
}

@keyframes trip-birds-glide {
  0% {
    opacity: 0;
    transform: translate(-22px, 8px);
  }
  16% {
    opacity: 0.9;
  }
  80% {
    opacity: 0.82;
  }
  100% {
    opacity: 0;
    transform: translate(46px, -8px);
  }
}

@media (max-width: 767px) {
  .language-trip-stage {
    left: 8px;
    right: 8px;
  }

  .language-trip-landmarks {
    max-width: 74%;
  }

  .trip-train-zh {
    width: 130px;
    height: 13px;
  }

  .trip-tram-ja {
    width: 108px;
    height: 16.5px;
  }

  .trip-cab {
    width: 40px;
    height: 12px;
  }

  .trip-ferry-ko {
    width: 62px;
    height: 14.5px;
  }
}
</style>
