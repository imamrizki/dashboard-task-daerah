import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '../../shared/ipc'

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>

// Langganan event dari main process; callback hanya menerima payload (objek Electron tidak diteruskan).
function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_e: unknown, payload: T) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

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
    writeText: (text) => invoke('clipboard:write', text),
    writeRich: (text, html) => invoke('clipboard:writeRich', text, html)
  },
  files: {
    saveCsv: (csv) => invoke('files:saveCsv', csv),
    pathFor: (file) => webUtils.getPathForFile(file)
  },
  local: {
    list: (path) => invoke('local:list', path),
    drives: () => invoke('local:drives'),
    mkdir: (path) => invoke('local:mkdir', path),
    rename: (from, name) => invoke('local:rename', from, name),
    move: (paths, dest) => invoke('local:move', paths, dest),
    copy: (paths, dest) => invoke('local:copy', paths, dest),
    trash: (paths) => invoke('local:trash', paths),
    open: (path) => invoke('local:open', path)
  },
  fm: {
    open: (target) => invoke('fm:open', target)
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
    copy: (sid, paths, dest) => invoke('sftp:copy', sid, paths, dest),
    chown: (sid, path, owner, group) => invoke('sftp:chown', sid, path, owner, group),
    download: (sid, remote) => invoke('sftp:download', sid, remote),
    upload: (sid, dir, paths) => invoke('sftp:upload', sid, dir, paths),
    downloadTo: (sid, remotes, localDir) => invoke('sftp:downloadTo', sid, remotes, localDir),
    edit: (sid, path) => invoke('sftp:edit', sid, path),
    events: (sid) => invoke('sftp:events', sid),
    transfers: (sid) => invoke('sftp:transfers', sid),
    clearTransfers: (sid) => invoke('sftp:clearTransfers', sid)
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
  update: {
    state: () => invoke('update:state'),
    check: () => invoke('update:check'),
    install: () => invoke('update:install'),
    downloadPortable: () => invoke('update:downloadPortable'),
    onState: (cb) => subscribe('update:state', cb)
  },
  notes: {
    list: () => invoke('notes:list'),
    save: (note) => invoke('notes:save', note),
    remove: (id) => invoke('notes:remove', id)
  },
  terminal: {
    open: (req) => invoke('terminal:open', req)
  },
  hosts: {
    check: (hosts) => invoke('hosts:check', hosts)
  },
  telegram: {
    get: () => invoke('telegram:get'),
    save: (input) => invoke('telegram:save', input),
    test: (input) => invoke('telegram:test', input),
    detectChat: (input) => invoke('telegram:detectChat', input)
  },
  redmine: {
    settings: {
      get: () => invoke('redmine:settings:get'),
      save: (input) => invoke('redmine:settings:save', input),
      test: (input) => invoke('redmine:settings:test', input)
    },
    state: () => invoke('redmine:state'),
    snapshot: () => invoke('redmine:snapshot'),
    refresh: () => invoke('redmine:refresh'),
    issue: (id) => invoke('redmine:issue', id),
    trackers: (ids) => invoke('redmine:trackers', ids),
    attachmentPreview: (id) => invoke('redmine:attachment:preview', id),
    attachmentOpen: (id) => invoke('redmine:attachment:open', id),
    attachmentSave: (id) => invoke('redmine:attachment:save', id),
    meta: (projectId) => invoke('redmine:meta', projectId),
    teams: () => invoke('redmine:teams'),
    teamMembers: (id: number) => invoke('redmine:teamMembers', id),
    update: (id, change) => invoke('redmine:update', id, change),
    report: {
      generate: (req) => invoke('redmine:report:generate', req),
      cancel: () => invoke('redmine:report:cancel'),
      exportXlsx: () => invoke('redmine:report:export'),
      onProgress: (cb) => subscribe('redmine:report:progress', cb)
    },
    points: {
      generate: (req) => invoke('redmine:points:generate', req),
      exportXlsx: () => invoke('redmine:points:export')
    },
    testNotify: () => invoke('redmine:testNotify'),
    onSnapshot: (cb) => subscribe('redmine:snapshot', cb),
    onState: (cb) => subscribe('redmine:state', cb),
    onFocus: (cb) => subscribe('redmine:focus', cb)
  }
}

contextBridge.exposeInMainWorld('api', api)
