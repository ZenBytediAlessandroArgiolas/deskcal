'use strict';
// Aggiornamenti automatici dalle Releases di GitHub (solo versione installata, non la portable).
const { app } = require('electron');

let autoUpdater = null;
let status = { state: 'idle', message: '' };
let onStatus = () => {};

function setStatus(state, message, extra = {}) {
  status = { state, message, ...extra };
  onStatus(status);
}

function init(cb) {
  onStatus = cb;
  if (!app.isPackaged) { setStatus('disabled', 'Aggiornamenti disponibili solo nella versione installata'); return; }
  if (process.env.PORTABLE_EXECUTABLE_FILE) { setStatus('disabled', 'La versione portable non si aggiorna da sola: usa l\'installer'); return; }
  try { ({ autoUpdater } = require('electron-updater')); } catch { setStatus('disabled', 'Modulo aggiornamenti non disponibile'); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => setStatus('checking', 'Controllo aggiornamenti…'));
  autoUpdater.on('update-not-available', () => setStatus('latest', `Hai l'ultima versione (${app.getVersion()})`));
  autoUpdater.on('update-available', (i) => setStatus('downloading', `Scarico la versione ${i.version}…`));
  autoUpdater.on('download-progress', (p) => setStatus('downloading', `Scarico l'aggiornamento… ${Math.round(p.percent)}%`));
  autoUpdater.on('update-downloaded', (i) => setStatus('ready', `Versione ${i.version} pronta: si installa alla chiusura`, { version: i.version }));
  autoUpdater.on('error', (e) => {
    const msg = String(e && e.message || e);
    setStatus('error', /404|401|403|authentication|private/i.test(msg)
      ? 'Non riesco a leggere le Releases: il repository GitHub è privato'
      : 'Controllo aggiornamenti non riuscito (sei offline?)');
  });
  check();
  setInterval(check, 6 * 3600 * 1000);
}

function check() {
  if (!autoUpdater) return status;
  autoUpdater.checkForUpdates().catch(() => {});
  return status;
}

function installNow() { if (autoUpdater && status.state === 'ready') autoUpdater.quitAndInstall(false, true); }
function getStatus() { return { ...status, current: app.getVersion() }; }

module.exports = { init, check, installNow, getStatus };
