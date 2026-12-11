<script setup lang="ts">
import { computed } from 'vue'
import { FileSymlink } from '@lucide/vue'
import { useBContext } from '@buddy-ui/vue'
import fileIconUrl from 'material-icon-theme/icons/file.svg?no-inline'
import type { FileEntry } from '../../../shared/files'
import { fileIconName } from '../file-icons'

const props = defineProps<{ path: string; kind?: FileEntry['kind']; expanded?: boolean; root?: boolean }>()
const { theme } = useBContext()
// In development Vite serves the package SVGs directly. The build copies them beside index.html.
const iconDirectory = import.meta.env.DEV ? fileIconUrl.slice(0, fileIconUrl.lastIndexOf('/') + 1) : import.meta.env.BASE_URL + 'file-icons/'
const src = computed(() => iconDirectory + fileIconName(props.path, {
  directory: props.kind === 'directory', expanded: !!props.expanded, root: !!props.root, light: theme.value === 'light',
}))
</script>
<template>
  <FileSymlink v-if="kind === 'symlink'" class="file-entry-icon" aria-hidden="true" />
  <img v-else :src="src" class="file-entry-icon" alt="" aria-hidden="true" draggable="false" />
</template>
<style scoped>
.file-entry-icon { display: inline-block; width: 16px; height: 16px; flex: none; vertical-align: middle; color: var(--au-text-secondary); }
</style>
