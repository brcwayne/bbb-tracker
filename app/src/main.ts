import { mount } from 'svelte'
import { initTheme } from './lib/theme'
import { initPwaUpdates } from './lib/pwaUpdate'
import './tokens.css'
import './app.css'
import './v3.css'
import './v4.css'
import App from './App.svelte'

initTheme()
void initPwaUpdates()

export default mount(App, { target: document.getElementById('app')! })
