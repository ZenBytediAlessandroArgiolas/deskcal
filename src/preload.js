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
  pomodoroSchedule: (at, title, body) => ipcRenderer.send('pomodoro:schedule', at, title, body),
  pomodoroCancel: () => ipcRenderer.send('pomodoro:cancel'),
  hide: () => ipcRenderer.send('win:minimize'),
  openExternal: (url) => ipcRenderer.send('win:openExternal', url),
  on: (channel, cb) => {
    const allowed = ['data:changed', 'calendars:status', 'ui:focus', 'ui:event', 'pomodoro:done'];
    if (!allowed.includes(channel)) return () => {};
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
});
