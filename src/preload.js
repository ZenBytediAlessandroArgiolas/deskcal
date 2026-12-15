'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskcal', {
  getData: () => ipcRenderer.invoke('data:get'),
  saveItem: (kind, item) => ipcRenderer.invoke('data:saveItem', kind, item),
  deleteItem: (kind, id) => ipcRenderer.invoke('data:deleteItem', kind, id),
  reorder: (kind, ids) => ipcRenderer.invoke('data:reorder', kind, ids),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  syncCalendars: () => ipcRenderer.invoke('calendars:sync'),
  getEvents: () => ipcRenderer.invoke('calendars:get'),
  testCalendar: (url) => ipcRenderer.invoke('calendars:test', url),
  googleSignIn: () => ipcRenderer.invoke('google:signIn'),
  googleListCalendars: (accountId) => ipcRenderer.invoke('google:listCalendars', accountId),
  googleSetCalendars: (accountId, list) => ipcRenderer.invoke('google:setCalendars', accountId, list),
  googleRemoveAccount: (accountId) => ipcRenderer.invoke('google:removeAccount', accountId),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  pomoGet: () => ipcRenderer.invoke('pomo:get'),
  pomoAction: (action, arg) => ipcRenderer.invoke('pomo:action', action, arg),
  toggleWidget: (name, open) => ipcRenderer.invoke('widget:toggle', name, open),
  closeWidget: () => ipcRenderer.send('widget:close'),
  openQuick: () => ipcRenderer.send('quick:open'),
  closeQuick: () => ipcRenderer.send('quick:close'),
  quickSave: (kind, item) => ipcRenderer.invoke('quick:save', kind, item),
  exportTasks: (format) => ipcRenderer.invoke('tasks:export', format),
  importTasksFile: () => ipcRenderer.invoke('tasks:importFile'),
  importTasksText: (text) => ipcRenderer.invoke('tasks:importText', text),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  backupChooseDir: () => ipcRenderer.invoke('backup:chooseDir'),
  backupOpen: () => ipcRenderer.invoke('backup:open'),
  backupRestore: () => ipcRenderer.invoke('backup:restore'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  justUpdated: () => ipcRenderer.invoke('app:justUpdated'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  hide: () => ipcRenderer.send('win:minimize'),
  openExternal: (url) => ipcRenderer.send('win:openExternal', url),
  on: (channel, cb) => {
    const allowed = ['data:changed', 'calendars:status', 'ui:focus', 'ui:event', 'pomo:state', 'update:status'];
    if (!allowed.includes(channel)) return () => {};
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
});
