// FILE: main.js

import { createApp } from 'vue'
import { Quasar, Notify } from 'quasar'
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import './styles/design-tokens.css'
import './styles/z-index.css'
import quasarLang from 'quasar/lang/zh-CN'

// Import icon libraries（Roboto 字体包已移除：与新系统字体栈打架，Quasar 字体由全局 font-family 接管）
import '@quasar/extras/material-icons/material-icons.css'
// A few examples for animations from Animate.css:
// import @quasar/extras/animate/fadeIn.css
// import @quasar/extras/animate/fadeOut.css

// Import Quasar css
import 'quasar/src/css/index.sass'

// 主题补丁必须在 Quasar CSS 之后加载，才能以同级选择器覆盖 .q-* 皮肤
import './styles/dark-theme.css'
import './styles/light-theme.css'

// Assumes your root component is App.vue
// and placed in same folder as main.js
import App from './App.vue'
import { resetMode } from '@shared/config/algorithmConfig.js'

const pinia = createPinia()
const myApp = createApp(App)

export default pinia
pinia.use(piniaPluginPersistedstate)
myApp.use(pinia)
myApp.use(
  Quasar, {
  plugins: { Notify },
  lang: quasarLang,
  /*
  config: {
    brand: {
      // primary: '#e46262',
      // ... or all other brand colors
    },
    notify: {...}, // default set of options for Notify Quasar plugin
    loading: {...}, // default set of options for Loading Quasar plugin
    loadingBar: { ... }, // settings for LoadingBar Quasar plugin
    // ..and many more (check Installation card on each Quasar component/directive/plugin)
  }
  */
})

// Assumes you have a <div id="app"></div> in your index.html
resetMode()
myApp.mount('#app')
