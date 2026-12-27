<script setup lang="ts">
import { t } from '../i18n'
import { computed, inject, ref } from 'vue'
import { BContextMenu, type MenuEntry } from '@buddy-ui/vue'
import { Copy, Download, ExternalLink, FolderOpen, Maximize2, MessageSquarePlus, SquareArrowOutUpRight } from '@lucide/vue'
import { copyImage, imageName, imagePaths, imageViewerActionsKey, isChatAttachableImage, type ViewerImage } from '../image-viewer'
import { useAppMessage } from '../message'

const props = withDefaults(defineProps<{
  image?: ViewerImage | null
  load?: (() => Promise<ViewerImage | null>) | undefined
  path?: string | undefined
  cwd?: string | undefined
  inline?: boolean
  disabled?: boolean
}>(), {
  image: null,
  inline: false,
  disabled: false,
})

const emit = defineEmits<{ open: [] }>()
const actions = inject(imageViewerActionsKey, undefined)
const message = useAppMessage()
const acting = ref(false)

const canCopy = computed(() => typeof navigator !== 'undefined' && !!navigator.clipboard && typeof ClipboardItem !== 'undefined')
const canOpenSystem = computed(() => !!window.desktop?.openImage && (!!props.image?.location || !!props.load))
const canReveal = computed(() => !!window.desktop?.revealImage && (!!props.image?.location || !!props.load))
const canSave = computed(() => !!window.desktop?.saveImageCopy && (!!props.image || !!props.load))
const canAttach = computed(() => {
  if (!actions?.canAddToChat.value) return false
  return props.image ? isChatAttachableImage(props.image.file.mime) : !!props.load
})
const revealLabel = computed(() => window.desktop?.isMac ? t('在 Finder 中显示') : t('在文件管理器中显示'))
const resolvedPaths = computed(() => imagePaths(props.cwd, props.path))

const menuItems = computed<MenuEntry[]>(() => {
  const items: MenuEntry[] = []
  if (props.image || props.load) {
    items.push({ id: 'open', label: t('打开') })
  }
  if (actions) {
    items.push({ id: 'tab', label: t('在新标签页中打开图像'), disabled: !(props.image || props.load) })
  }
  if (window.desktop?.openImage) {
    items.push({ id: 'open-system', label: t('用系统默认应用打开'), disabled: !canOpenSystem.value })
  }
  items.push(
    { id: 'attach', label: t('添加到聊天'), separatorBefore: items.length > 0, disabled: !canAttach.value },
    { id: 'copy', label: t('复制图像'), disabled: !canCopy.value || !(props.image || props.load) },
    { id: 'reveal', label: revealLabel.value, separatorBefore: true, disabled: !canReveal.value },
    { id: 'save', label: t('另存为...'), disabled: !canSave.value },
  )
  if (resolvedPaths.value) {
    items.push(
      { id: 'copy-abs-path', label: t('复制绝对路径'), separatorBefore: true },
      { id: 'copy-rel-path', label: t('复制相对路径') },
    )
  }
  return items
})

const menuIcons: Record<string, unknown> = {
  open: Maximize2,
  tab: ExternalLink,
  'open-system': SquareArrowOutUpRight,
  attach: MessageSquarePlus,
  copy: Copy,
  reveal: FolderOpen,
  save: Download,
  'copy-abs-path': Copy,
  'copy-rel-path': Copy,
}

function formatError(cause: unknown): string {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : t('暂时无法完成图片操作。')
}

async function resolveTarget(): Promise<ViewerImage | null> {
  if (props.image) return props.image
  if (!props.load) return null
  return await props.load()
}

async function handleSelect(id: string) {
  if (acting.value) return
  if (id === 'open') {
    emit('open')
    return
  }
  if (id === 'copy-abs-path' || id === 'copy-rel-path') {
    const paths = resolvedPaths.value
    if (!paths) return
    try {
      await navigator.clipboard.writeText(id === 'copy-abs-path' ? paths.absolute : paths.relative)
      message.success(id === 'copy-abs-path' ? t('已复制绝对路径') : t('已复制相对路径'), { duration: 2200 })
    } catch (cause) {
      message.error(formatError(cause))
    }
    return
  }
  acting.value = true
  try {
    const target = await resolveTarget()
    if (!target) {
      message.error(t('无法读取图片。'))
      return
    }
    switch (id) {
      case 'tab': {
        const focus = actions?.openTab(target)
        focus?.()
        break
      }
      case 'open-system': {
        if (!target.location) {
          message.error(t('无法打开图片文件。'))
          return
        }
        await window.desktop?.openImage?.({ ...target.location })
        break
      }
      case 'attach': {
        if (!isChatAttachableImage(target.file.mime)) {
          message.error(t('暂时无法完成图片操作。'))
          return
        }
        const focus = await actions?.addToChat(target)
        focus?.()
        break
      }
      case 'copy': {
        await copyImage(target.file)
        message.success(t('已复制图像'), { duration: 2200 })
        break
      }
      case 'reveal': {
        if (!target.location) {
          message.error(t('无法定位图片文件。'))
          return
        }
        await window.desktop?.revealImage({ ...target.location })
        break
      }
      case 'save': {
        if (await window.desktop?.saveImageCopy({ name: imageName(target.file), mime: target.file.mime, data: target.file.data })) {
          message.success(t('已保存图片副本'), { duration: 2200 })
        }
        break
      }
    }
  } catch (cause) {
    message.error(formatError(cause))
  } finally {
    acting.value = false
  }
}
</script>

<template>
  <BContextMenu
    :items="menuItems"
    :label="t('图像操作')"
    :disabled="disabled || acting"
    :class="inline ? 'image-context-menu-inline' : 'image-context-menu-block'"
    @select="handleSelect"
  >
    <slot />
    <template #item="{ item }">
      <span class="file-tab-menu-item">
        <component :is="menuIcons[item.id]" v-if="menuIcons[item.id]" class="file-tab-menu-icon" aria-hidden="true" />
        <span>{{ item.label }}</span>
      </span>
    </template>
  </BContextMenu>
</template>
