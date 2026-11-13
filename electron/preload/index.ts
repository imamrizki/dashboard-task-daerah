import { contextBridge, ipcRenderer, webUtils } from 'electron'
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
    saveCsv: (csv) => invoke('files:saveCsv', csv),
    pathFor: (file) => webUtils.getPathForFile(file)
  },
  sftp: {
    connect: (req) => invoke('sftp:connect', req),
    disconnect: (sid) => invoke('sftp:disconnect', sid),
    list: (sid, path) => invoke('sftp:list', sid, path),
    mkdir: (sid, path) => invoke('sftp:mkdir', sid, path),
    touch: (sid, path) => invoke('sftp:touch', sid, path),
    rename: (sid, from, to) => invoke('sftp:rename', sid, from, to),
    remove: (sid, paths) => invoke('sftp:remove', sid, paths),
    chmod: (sid, path, mode) => invoke('sftp:chmod', sid, path, mode),
    download: (sid, remote) => invoke('sftp:download', sid, remote),
    upload: (sid, dir, paths) => invoke('sftp:upload', sid, dir, paths),
    edit: (sid, path) => invoke('sftp:edit', sid, path),
    events: (sid) => invoke('sftp:events', sid)
  },
  vault: {
    state: () => invoke('vault:state'),
    unlock: (password) => invoke('vault:unlock', password),
    lock: () => invoke('vault:lock'),
    list: () => invoke('vault:list'),
    reveal: (id) => invoke('vault:reveal', id),
    bulkSet: (ids, patch) => invoke('vault:bulkSet', ids, patch),
    importEntries: (entries) => invoke('vault:import', entries),
    remove: (ids) => invoke('vault:remove', ids),
    changePassword: (o, n) => invoke('vault:changePassword', o, n),
    test: (ids) => invoke('vault:test', ids),
    forgetHostKey: (id) => invoke('vault:forgetHostKey', id)
  },
  terminal: {
    open: (req) => invoke('terminal:open', req)
  },
  hosts: {
    check: (hosts) => invoke('hosts:check', hosts)
  }
}

contextBridge.exposeInMainWorld('api', api)
