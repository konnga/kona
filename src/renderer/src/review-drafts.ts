import { ref } from 'vue'
import type { ReviewNote } from './diff-review'

// Renderer memory only, shared across inspector mounts and isolated by session.
export const reviewDrafts = ref<Record<string, ReviewNote[]>>({})
