<script setup lang="ts">
import { computed } from 'vue'
import { BRAND_ASSETS, type BrandAsset, type BrandKey } from '../../data/brands'

const props = withDefaults(
  defineProps<{
    brand: BrandKey
    size?: number
  }>(),
  { size: 15 },
)

const entry = computed<BrandAsset>(() => BRAND_ASSETS[props.brand])
const maskStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  maskImage: `url("${entry.value.src}")`,
  WebkitMaskImage: `url("${entry.value.src}")`,
}))
</script>

<template>
  <span
    v-if="entry.monochrome"
    class="b-mark mono"
    :style="maskStyle"
    aria-hidden="true"
  />
  <img
    v-else
    class="b-mark"
    :src="entry.src"
    :width="size"
    :height="size"
    alt=""
    aria-hidden="true"
  />
</template>

<style scoped>
.b-mark {
  display: inline-block;
  flex: none;
  object-fit: contain;
}

.b-mark.mono {
  background-color: currentColor;
  mask-size: contain;
  mask-repeat: no-repeat;
  mask-position: center;
  -webkit-mask-size: contain;
  -webkit-mask-repeat: no-repeat;
  -webkit-mask-position: center;
}
</style>
