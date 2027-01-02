import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { installGlobalErrorLogging } from './lib/runLog'
import { installTranslateDomGuard } from './lib/translateDomGuard'
import { IS_NATIVE_APP, isStandalonePWA } from './lib/platform'
import { installNativeDownloads } from './lib/fileSave'
import { installDebugRecorder } from './lib/debugRecorder'
import { installHoverScrollTruncated } from './lib/hoverScrollTruncated'
import { installImageFade } from './lib/imageFade'
import { installBrokenImages } from './lib/brokenImages'
import { installSmoothWheel } from './lib/smoothWheel'
import { installVolumeWheel } from './lib/volumeWheel'
import { installRowKeys } from './lib/rowKeys'
import { installTabbing } from './lib/tabbing'
import { installReduceEffects } from './lib/reduceEffects'
import { installTouchMenu } from './lib/touchMenu'
import { isMobileViewport } from './hooks/useIsMobile'

installDebugRecorder()
installReduceEffects()
installGlobalErrorLogging()
installTranslateDomGuard()
installNativeDownloads()
installHoverScrollTruncated()
installImageFade()
installBrokenImages()
installSmoothWheel()
installTouchMenu(isMobileViewport)
installVolumeWheel()
installRowKeys()
installTabbing()

// iOS home-screen apps have shipped several WebKit versions that size the
// viewport as if Safari's bottom toolbar could still appear - chrome that
// cannot exist outside a browser tab. 100dvh and window.innerHeight both
// come back short by exactly that phantom toolbar, leaving a dead strip of
// bare background across the bottom of the screen. 100lvh (the *largest*
// viewport - every retractable bar retracted) is the real fullscreen height
// there. index.css keys --app-height off this class; a genuine browser tab
// keeps dvh, where lvh would instead run content under the visible toolbar.
document.documentElement.classList.toggle(
  'standalone',
  isStandalonePWA(),
)

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

// Register the PWA service worker, only over http(s). Registered after load so
// it never competes with first paint.
if (
  !IS_NATIVE_APP &&
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.protocol === 'http:')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err)
    })
  })
}
