// FILE: main.js

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import './styles/design-tokens.css'
import './styles/z-index.css'
import './styles/dark-theme.css'
import './styles/light-theme.css'
import App from './App.vue'
import { resetMode } from '@shared/config/algorithmConfig.js'

const pinia = createPinia()
const myApp = createApp(App)

export default pinia
pinia.use(piniaPluginPersistedstate)
myApp.use(pinia)

resetMode()
myApp.mount('#app')
