<script setup lang="ts">
import { ref } from 'vue'
import { BDisclosureGroup } from '@buddy-ui/vue'
import type { ChatItem } from '../../../shared/protocol'
import ConversationItem from './ConversationItem.vue'
defineProps<{ items: ChatItem[] }>()
const expanded = ref(false)
</script>
<template>
  <BDisclosureGroup variant="plain" v-model:open="expanded" :label="`${items.length} 步`" class="conversation-process">
    <div class="process-items"><ConversationItem v-for="item in items" :key="item.id" :item="item" /></div>
  </BDisclosureGroup>
</template>
