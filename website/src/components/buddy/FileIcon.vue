<script setup lang="ts">
export type FileIconKind =
  | 'ts'
  | 'test-ts'
  | 'folder-src-open'
  | 'folder-secure-open'
  | 'folder-secure'
  | 'folder-controller-open'
  | 'folder-test'
  | 'folder-test-open'
  | 'folder-open'
  | 'folder'

withDefaults(
  defineProps<{
    kind: FileIconKind
    size?: number
  }>(),
  { size: 16 },
)
</script>

<template>
  <!-- Exact material-icon-theme SVGs matching Kona desktop FileEntryIcon.vue -->
  <svg
    v-if="kind === 'ts'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#0288d1"
      d="M2 2v12h12V2zm4 6h3v1H8v4H7V9H6zm5 0h2v1h-2v1h1a1.003 1.003 0 0 1 1 1v1a1.003 1.003 0 0 1-1 1h-2v-1h2v-1h-1a1.003 1.003 0 0 1-1-1V9a1.003 1.003 0 0 1 1-1"
    />
  </svg>

  <svg
    v-else-if="kind === 'test-ts'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 32 32"
    aria-hidden="true"
  >
    <path
      fill="#0288d1"
      d="M20 4v2h-2v4.531l.264.461 7.473 13.078a2 2 0 0 1 .263.992V26a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-.938a2 2 0 0 1 .264-.992l7.473-13.078.263-.46V6h-2V4zm0-2h-8a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2v2L4.527 23.078A4 4 0 0 0 4 25.062V26a4 4 0 0 0 4 4h16a4 4 0 0 0 4-4v-.938a4 4 0 0 0-.527-1.984L20 10V8a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2"
    />
    <circle cx="17" cy="17" r="1" fill="#0288d1" />
    <path
      fill="#0288d1"
      d="M19.72 20.715a1 1 0 0 0-1.134-.318 5 5 0 0 1-1.18.262 3.95 3.95 0 0 1-1.862-.292 2.74 2.74 0 0 0-3.371.489 2 2 0 0 0-.237.35L10 24h12Z"
    />
  </svg>

  <svg
    v-else-if="kind === 'folder-src-open'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#4caf50"
      d="M14.483 6H4.721a1 1 0 0 0-.949.684L2 12V5h12a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232l-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h11l2.403-5.606A1 1 0 0 0 14.483 6"
    />
    <path
      fill="#c8e6c9"
      d="M9.225 15a.5.5 0 0 1-.12-.014.57.568 0 0 1-.414-.661l1.549-7.872a.566.565 0 0 1 .254-.372.53.53 0 0 1 .4-.067.57.57 0 0 1 .415.662l-1.552 7.872a.56.56 0 0 1-.253.371.53.53 0 0 1-.28.081m3.105-1h-.038a.54.54 0 0 1-.382-.206.583.582 0 0 1 .057-.774l2.664-2.483-2.653-2.312a.583.582 0 0 1-.08-.772.54.54 0 0 1 .377-.218.53.53 0 0 1 .406.129l3.126 2.727a.579.578 0 0 1 .002.862l-3.114 2.904a.536.535 0 0 1-.365.144zm-4.661 0a.536.535 0 0 1-.365-.146L4.186 10.95a.58.58 0 0 1-.005-.846l.01-.01 3.128-2.726a.516.515 0 0 1 .4-.13.54.54 0 0 1 .38.218.583.582 0 0 1-.08.773l-2.65 2.31 2.663 2.482a.579.578 0 0 1 .056.774.536.535 0 0 1-.381.206z"
    />
  </svg>

  <svg
    v-else-if="kind === 'folder-secure-open'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#f9a825"
      d="M14.483 6H4.721a1 1 0 0 0-.949.684L2 12V5h12a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232l-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h11l2.403-5.606A1 1 0 0 0 14.483 6"
    />
    <path
      fill="#fff9c4"
      d="M14 8V6.086a2.06 2.06 0 0 0-1.804-2.076A2 2 0 0 0 10 6v2H9a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1zm-2 4a1 1 0 1 1 1-1 1 1 0 0 1-1 1m1-4h-2V6a1 1 0 0 1 2 0z"
    />
  </svg>

  <svg
    v-else-if="kind === 'folder-secure'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#f9a825"
      d="m6.922 3.768-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232"
    />
    <path
      fill="#fff9c4"
      d="M14 8V6.086a2.06 2.06 0 0 0-1.804-2.076A2 2 0 0 0 10 6v2H9a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1zm-2 4a1 1 0 1 1 1-1 1 1 0 0 1-1 1m1-4h-2V6a1 1 0 0 1 2 0z"
    />
  </svg>

  <svg
    v-else-if="kind === 'folder-controller-open'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#ffc107"
      d="M14.483 6H4.721a1 1 0 0 0-.949.684L2 12V5h12a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232l-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h11l2.403-5.606A1 1 0 0 0 14.483 6"
    />
    <path
      fill="#fff9c4"
      d="M11.5 12.075A1.6 1.6 0 0 1 9.88 10.5a1.62 1.62 0 1 1 1.62 1.575m3.438-1.138a4 4 0 0 0 .032-.437 4 4 0 0 0-.032-.45l.976-.734a.223.223 0 0 0 .056-.288l-.927-1.556a.23.23 0 0 0-.282-.1l-1.15.45a3.4 3.4 0 0 0-.783-.44l-.171-1.193A.23.23 0 0 0 12.425 6h-1.85a.23.23 0 0 0-.232.189l-.17 1.193a3.4 3.4 0 0 0-.782.44l-1.152-.45a.23.23 0 0 0-.282.1l-.925 1.556a.22.22 0 0 0 .056.288l.975.734a4 4 0 0 0-.032.45 4 4 0 0 0 .032.437l-.975.746a.22.22 0 0 0-.056.288l.925 1.558a.235.235 0 0 0 .282.099l1.152-.455a3.2 3.2 0 0 0 .782.446l.17 1.192a.23.23 0 0 0 .232.189h1.85a.23.23 0 0 0 .232-.189l.17-1.192a3.4 3.4 0 0 0 .783-.446l1.151.455a.24.24 0 0 0 .283-.1l.926-1.557a.223.223 0 0 0-.056-.288z"
    />
  </svg>

  <svg
    v-else-if="kind === 'folder-test-open'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#00bfa5"
      d="M14.483 6H4.721a1 1 0 0 0-.949.684L2 12V5h12a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232l-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h11l2.403-5.606A1 1 0 0 0 14.483 6"
    />
    <path
      fill="#a7ffeb"
      d="M8 6v1h1v6a2 2 0 0 0 4 0V7h1V6Zm2.5 7a.5.5 0 1 1 .5-.5.5.5 0 0 1-.5.5m1-2a.5.5 0 1 1 .5-.5.5.5 0 0 1-.5.5m.5-2h-2V7h2z"
    />
  </svg>

  <svg
    v-else-if="kind === 'folder-test'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#00bfa5"
      d="m6.922 3.768-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232"
    />
    <path
      fill="#a7ffeb"
      d="M8 6v1h1v6a2 2 0 0 0 4 0V7h1V6Zm2.5 7a.5.5 0 1 1 .5-.5.5.5 0 0 1-.5.5m1-2a.5.5 0 1 1 .5-.5.5.5 0 0 1-.5.5m.5-2h-2V7h2z"
    />
  </svg>

  <svg
    v-else-if="kind === 'folder-open'"
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#90a4ae"
      d="M14.483 6H4.721a1 1 0 0 0-.949.684L2 12V5h12a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232l-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h11l2.403-5.606A1 1 0 0 0 14.483 6"
    />
  </svg>

  <svg
    v-else
    class="file-entry-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      fill="#90a4ae"
      d="m6.922 3.768-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232"
    />
  </svg>
</template>

<style scoped>
.file-entry-icon {
  display: inline-block;
  flex: none;
  vertical-align: middle;
}
</style>
