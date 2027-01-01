<script setup lang="ts" generic="T">
import { ref, watchPostEffect } from 'vue'

type LinkState = 'off' | 'selected' | 'active'
const props = defineProps<{
  items: readonly T[]
  itemKey: (item: T) => string
  state?: (item: T) => LinkState
}>()
const canvas = ref<SVGSVGElement>()
const list = ref<HTMLUListElement>()
const paths = ref<string[]>([])

// The SVG occupies just the gap between the source and its targets. Each row
// can change height independently when paths and session titles wrap.
watchPostEffect(onCleanup => {
  const svg = canvas.value
  const rows = list.value
  if (!svg || !rows) return
  const items = props.items
  const observer = new ResizeObserver(() => {
    const { width, height, top } = svg.getBoundingClientRect()
    const middle = width / 2
    const stacked = getComputedStyle(svg).getPropertyValue('--stacked').trim() === '1'
    paths.value = items.map((_, index) => {
      const row = rows.children[index]!.getBoundingClientRect()
      const y = row.top - top + row.height / 2
      if (stacked) return `M ${middle} 0 V ${y - 12} Q ${middle} ${y} ${width} ${y}`
      return `M 0 ${height / 2} C ${middle} ${height / 2} ${middle} ${y} ${width} ${y}`
    })
  })
  observer.observe(svg)
  for (const row of rows.children) observer.observe(row)
  onCleanup(() => observer.disconnect())
})
</script>

<template>
  <div class="topology-branches">
    <svg ref="canvas" class="topology-links" aria-hidden="true" focusable="false">
      <g
        v-for="(item, index) in items"
        :key="itemKey(item)"
        :data-state="state?.(item) ?? 'active'"
        :style="{ '--phase': -index * 0.93 + 's' }"
      >
        <path class="link" :d="paths[index]" />
        <path class="packet" :d="paths[index]" pathLength="100" />
      </g>
    </svg>
    <ul ref="list" class="topology-rows">
      <li v-for="item in items" :key="itemKey(item)">
        <slot :item="item" :state="state?.(item) ?? 'active'" />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.topology-branches { position: relative; min-width: 0; padding-left: var(--link-width); }
.topology-links {
  position: absolute;
  inset: 0 auto 0 0;
  width: var(--link-width);
  height: 100%;
  pointer-events: none;
  fill: none;
  stroke: var(--au-accent);
  stroke-linecap: round;
}
.topology-rows { margin: 0; padding: var(--branch-inset, 0) 0 0; list-style: none; }
.topology-rows li { padding-block: 5px; }
.link {
  --line-color: color-mix(in srgb, var(--au-accent) 55%, var(--au-line));
  stroke: var(--line-color);
  stroke-width: 1.4;
  stroke-dasharray: 3 5;
  transition: stroke 160ms ease;
}
g[data-state="off"] .link {
  stroke: color-mix(in srgb, var(--au-text) 18%, transparent);
  stroke-dasharray: 2 5;
}
:where(g[data-state="active"]) .link {
  stroke: var(--active-link, var(--line-color));
  animation: link-flow .8s linear infinite;
}
g:not([data-state="active"]) > .packet { display: none; }
.packet {
  stroke-width: 5;
  stroke-dasharray: .1 120;
  filter: drop-shadow(0 0 3px var(--au-accent-border));
  animation: packet-flow 3.2s linear calc(var(--flow-phase, 0s) + var(--phase)) infinite;
}
@keyframes link-flow {
  to { stroke-dashoffset: -8; }
}
@keyframes packet-flow {
  0% { stroke-dashoffset: 0; opacity: 0; }
  5%, 35% { opacity: 1; }
  40%, 100% { stroke-dashoffset: -100; opacity: 0; }
}
:is(.workspace, .settings-modal-sheet)[data-reduced-motion] .topology-links path { animation: none; }
:is(.workspace, .settings-modal-sheet)[data-reduced-motion] .packet { display: none; }
@media (prefers-reduced-motion: reduce) {
  .topology-links path { animation: none; }
  .packet { display: none; }
}
</style>
