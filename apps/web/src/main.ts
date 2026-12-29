import { createApp } from 'vue'
import '@buddy-ui/vue/styles'
import './workbench-theme.css'
import './styles.css'
import { ensureLocaleCatalog, initRendererLocale, locale } from './i18n'
import App from './App.vue'
import { dirtyFiles } from './file-drafts'
import { suppressNativeTooltip } from './tooltip-guard'

window.addEventListener('beforeunload', event => { if (dirtyFiles.value.length) { event.preventDefault(); event.returnValue = '' } })

const start = () => {
  void initRendererLocale()
  document.body.addEventListener('pointerover', suppressNativeTooltip, true)
  createApp(App).mount('#app')
}

if (locale.value === 'zh-CN') start()
else void ensureLocaleCatalog(locale.value).catch(() => {}).finally(start)
