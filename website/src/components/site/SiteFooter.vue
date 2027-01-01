<script setup lang="ts">
import { computed } from 'vue'
import { BButton } from '@buddy-ui/vue'
import { ArrowUpRight } from '@lucide/vue'
import { CONTENT, GITHUB_REPO_URL, type Locale } from '../../i18n/content'
import { withBase } from '../../utils/url'
import DownloadBackdrop from './DownloadBackdrop.vue'
import SiteDownload from './SiteDownload.vue'

const props = defineProps<{ lang: Locale; compact?: boolean }>()
const t = computed(() => CONTENT[props.lang])
const linkColumns = computed(() => [t.value.footer.links.slice(0, 4), t.value.footer.links.slice(4)])

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <footer class="site-footer" :class="{ 'footer-compact': compact }">
    <DownloadBackdrop />
    <section v-if="!compact" id="download" class="final-band" aria-labelledby="download-title">
      <div class="wrap final-inner">
        <div class="final-copy">
          <h2 id="download-title">{{ t.final.title }}</h2>
          <p class="final-sub">{{ t.final.sub }}</p>
          <div class="final-cta">
            <SiteDownload :lang="lang" />
            <BButton variant="secondary" size="md" class="final-button final-source" @click="openExternal(GITHUB_REPO_URL)">
              <span>{{ t.final.secondaryCta }}</span>
              <ArrowUpRight :size="16" />
            </BButton>
          </div>
        </div>
        <div class="final-art" aria-hidden="true">
          <img
            :src="withBase('art/terminal-garden.webp')"
            alt=""
            width="800"
            height="762"
            loading="lazy"
            decoding="async"
          />
        </div>
      </div>
    </section>
    <div class="wrap footer-content">
      <div class="footer-inner">
        <div class="footer-brand">
          <a class="footer-home" :href="withBase(lang === 'en' ? 'en/' : '')" aria-label="Kona">
            <img :src="withBase('kona-logo.png')" alt="" width="32" height="32" />
            <span>Kona</span>
          </a>
          <p>{{ t.footer.licenseNote }}</p>
        </div>
        <nav class="footer-links" :aria-label="lang === 'zh' ? '文档与社区' : 'Documentation and community'">
          <div v-for="(column, index) in linkColumns" :key="index" class="footer-link-column">
            <a
              v-for="link in column"
              :key="link.href"
              :href="link.href"
              :target="link.external ? '_blank' : undefined"
              :rel="link.external ? 'noopener noreferrer' : undefined"
            >
              <span>{{ link.label }}</span>
              <ArrowUpRight v-if="link.external" :size="13" aria-hidden="true" />
            </a>
          </div>
        </nav>
      </div>
      <div class="footer-bottom">{{ t.footer.legal }}</div>
      <div class="footer-wordmark" aria-hidden="true">
        <svg viewBox="0 0 1120 300" focusable="false">
          <text x="0" y="286" textLength="1112" lengthAdjust="spacingAndGlyphs">Kona</text>
        </svg>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.site-footer {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  color: var(--au-text);
  background: var(--au-bg);
  border-top: 1px solid var(--au-line);
}

.wrap {
  position: relative;
  max-width: var(--wrap);
  margin: 0 auto;
  padding: 0 var(--gutter);
}

.footer-compact .footer-wordmark { display: none; }
.footer-compact .footer-inner { border-top: 0; }

.final-band {
  position: relative;
  padding: 88px 0 84px;
  scroll-margin-top: 64px;
}

.final-inner {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 0.8fr);
  align-items: center;
  gap: 56px;
}

.final-copy h2 {
  margin: 0;
  max-width: 12em;
  font-size: clamp(40px, 4.5vw, 62px);
  font-weight: 720;
  line-height: 1.15;
  letter-spacing: -0.045em;
  text-wrap: balance;
}

.final-sub {
  max-width: 34em;
  margin: 24px 0 30px;
  color: var(--au-text-secondary);
  font-size: 17px;
  line-height: 1.7;
  text-wrap: pretty;
}

.final-cta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.final-button {
  height: 48px;
  padding: 0 22px;
  border-radius: 12px;
  font-size: 15px;
  font-weight: 550;
}

.final-source :deep(svg) {
  color: var(--au-text-secondary);
  transition: transform 180ms ease;
}

.final-source:hover :deep(svg) { transform: translate(2px, -2px); }

.final-art {
  position: relative;
  isolation: isolate;
  width: 100%;
  max-width: 390px;
  justify-self: end;
}

.final-art::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 5% -8% -4%;
  background: radial-gradient(ellipse, color-mix(in srgb, var(--atelier-accent) 14%, transparent), transparent 70%);
}

.final-art img {
  width: 100%;
  height: auto;
  filter: drop-shadow(0 18px 22px rgb(36 28 16 / 0.16));
}

.footer-inner {
  display: flex;
  justify-content: space-between;
  gap: 64px;
  padding: 40px 0 42px;
  border-top: 1px solid var(--au-line);
}

.footer-home {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  text-decoration: none;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.045em;
}

.footer-brand p {
  max-width: 24em;
  margin: 14px 0 0;
  color: var(--au-text-secondary);
  font-size: 13px;
  line-height: 1.7;
}

.footer-links {
  display: grid;
  grid-template-columns: repeat(2, minmax(120px, 1fr));
  gap: 24px 72px;
}

.footer-link-column {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 14px;
}

.footer-links a {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--au-text-secondary);
  text-decoration: none;
  font-size: 13px;
  transition: color 140ms ease;
}

.footer-links a svg {
  opacity: 0;
  transform: translate(-3px, 3px);
  transition: opacity 140ms ease, transform 140ms ease;
}

.footer-links a:hover,
.footer-links a:focus-visible { color: var(--au-text); }

.footer-links a:hover svg,
.footer-links a:focus-visible svg { opacity: 0.7; transform: translate(0, 0); }

.footer-bottom {
  padding: 12px 0 28px;
  color: var(--au-text-tertiary);
  font-size: 12px;
}

.footer-wordmark {
  margin: 0 -8px -6px;
  pointer-events: none;
  color: color-mix(in srgb, var(--au-accent) 20%, var(--au-bg));
  mask-image: linear-gradient(#000 55%, rgb(0 0 0 / 0.3));
}

.footer-wordmark svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  fill: currentColor;
}

.footer-wordmark text {
  font-family: var(--font-sans);
  font-size: 398px;
  font-weight: 700;
  letter-spacing: -0.035em;
}

@media (max-width: 880px) {
  .final-inner { gap: 24px; grid-template-columns: minmax(0, 1.5fr) minmax(0, 0.8fr); }
  .final-copy h2 { font-size: clamp(34px, 5vw, 46px); }
  .final-sub { font-size: 16px; }
  .footer-links { gap: 24px 32px; }
}

@media (max-width: 580px) {
  .final-band { padding: 36px 0 56px; }
  .final-inner { display: flex; flex-direction: column-reverse; gap: 28px; text-align: center; }
  .final-copy h2 { max-width: 12em; margin: 0 auto; font-size: 36px; }
  .final-sub { margin: 20px 0 26px; text-wrap: balance; }
  .final-cta { justify-content: center; gap: 10px; }
  .final-art { width: min(264px, 80%); }
  .footer-inner { flex-direction: column; gap: 32px; padding: 30px 0; }
  .footer-links { gap: 24px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .footer-bottom { padding-bottom: 24px; }
  .footer-wordmark { margin: 0 -2px -1px; }
}

@media (prefers-reduced-motion: reduce) {
  .final-source :deep(svg),
  .footer-links a,
  .footer-links a svg { transition: none; }
}
</style>
