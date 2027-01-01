<template>
  <svg class="daemon-glyph" viewBox="0 0 44 44" width="44" height="44" fill="none" aria-hidden="true" focusable="false">
    <rect class="glyph-surface" x=".5" y=".5" width="43" height="43" rx="11" />
    <path class="glyph-traces" d="M22 7v6m0 18v6M7 22h6m18 0h6M10 10l5 5m14 14 5 5m0-24-5 5M15 29l-5 5" />
    <path class="glyph-hub" d="M22 12.5 30.2 17.25v9.5L22 31.5l-8.2-4.75v-9.5Z" />
    <path class="glyph-prompt" d="m18.4 19.7 2.6 2.4-2.6 2.4m4.7.2h2.6" />
  </svg>
</template>

<style scoped>
.daemon-glyph {
  display: block;
  color: var(--atelier-accent);
}

.glyph-surface {
  fill: currentColor;
  fill-opacity: 0.09;
  stroke: currentColor;
  stroke-opacity: 0.27;
}

.glyph-traces,
.glyph-hub,
.glyph-prompt {
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.glyph-traces { opacity: 0.45; }
.glyph-hub { fill: var(--atelier-card); stroke-width: 1.2; }
.glyph-prompt { stroke-width: 1.35; }
</style>
