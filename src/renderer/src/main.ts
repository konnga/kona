import { createApp } from 'vue'
import '@buddy-ui/vue/styles'
import '@buddy-ui/agent/styles'
import './workbench-theme.css'
import './styles.css'
import { initRendererLocale } from './i18n'
import App from './App.vue'
import { dirtyFiles } from './file-drafts'

void initRendererLocale()
window.addEventListener('beforeunload', event => { if (dirtyFiles.value.length) { event.preventDefault(); event.returnValue = '' } })

createApp(App).mount('#app')
