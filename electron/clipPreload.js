// The lyric clip window's bridge (electron/lyricClip.js): the page asks what to draw, and says how its rehearsal is
// coming along. Nothing else.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('clipPage', {
  job: () => ipcRenderer.invoke('lyric-clip:job'),
  progress: (share) => ipcRenderer.send('lyric-clip:rehearsed', Number(share) || 0),
})
