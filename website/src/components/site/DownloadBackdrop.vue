<template>
  <div class="download-backdrop" aria-hidden="true">
    <div class="backdrop-light" />
    <div class="backdrop-dots" />
    <svg class="backdrop-lines" viewBox="0 0 1440 560" fill="none" focusable="false">
      <path d="M720 620 0 320M720 620 0 80M720 620 220 0M720 620 470 0M720 620 970 0M720 620 1220 0M720 620 1440 80M720 620 1440 320" />
      <ellipse cx="720" cy="620" rx="920" ry="470" />
      <ellipse cx="720" cy="620" rx="920" ry="320" />
    </svg>
  </div>
</template>

<style scoped>
.download-backdrop {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  color: var(--au-accent);
}

.backdrop-light {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 60% 44% at 50% 110%, color-mix(in srgb, var(--atelier-accent) 27%, transparent), transparent),
    radial-gradient(ellipse 36% 30% at 86% 23%, color-mix(in srgb, var(--au-accent) 9%, transparent), transparent);
}

.backdrop-dots {
  position: absolute;
  inset: 28% 0 0;
  background-image: radial-gradient(circle, currentColor 0.7px, transparent 0.9px);
  background-size: 14px 14px;
  opacity: 0.18;
  mask-image: linear-gradient(transparent, #000);
}

.backdrop-lines {
  position: absolute;
  bottom: 0;
  left: 50%;
  width: max(100%, 960px);
  height: auto;
  transform: translateX(-50%);
  stroke: currentColor;
  stroke-width: 0.6;
  opacity: 0.12;
  mask-image: linear-gradient(transparent, #000);
}

@media (max-width: 580px) {
  .backdrop-dots { opacity: 0.13; }
}
</style>
