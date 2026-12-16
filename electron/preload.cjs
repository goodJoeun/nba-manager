// 화면(out/)과 셸(main.cjs) 사이의 다리: window.hoopNative로 저장소·파일 창·Steam을 내준다 (src/platform/index.ts NativeBridge)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hoopNative', {
  store: {
    read: (key) => ipcRenderer.invoke('store:read', key),
    write: (key, json) => ipcRenderer.invoke('store:write', key, json),
    remove: (key) => ipcRenderer.invoke('store:remove', key),
  },
  saveFile: (name, text) => ipcRenderer.invoke('file:save', name, text),
  openFile: (extensions) => ipcRenderer.invoke('file:open', extensions),
  quit: () => ipcRenderer.send('app:quit'),
  fullscreen: (on) => ipcRenderer.invoke('win:fullscreen', on),
  steam: {
    available: () => ipcRenderer.invoke('steam:available'),
    unlock: (key) => ipcRenderer.send('steam:unlock', key),
  },
});
