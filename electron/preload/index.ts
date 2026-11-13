import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../../shared/ipc'

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>

const api: Api = {
  settings: {
    get: () => invoke('settings:get'),
    save: (input) => invoke('settings:save', input),
    test: (input) => invoke('settings:test', input)
  },
  sync: {
    run: () => invoke('sync:run')
  },
  dataset: {
    get: () => invoke('dataset:get')
  },
  shell: {
    openExternal: (url) => invoke('shell:openExternal', url)
  },
  clipboard: {
    writeText: (text) => invoke('clipboard:write', text)
  },
  files: {
    saveCsv: (csv) => invoke('files:saveCsv', csv)
  }
}

contextBridge.exposeInMainWorld('api', api)
