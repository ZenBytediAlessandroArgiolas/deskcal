'use strict';
// Backup automatico giornaliero dei dati (calendari, task, note, impostazioni).
// Cartella predefinita: OneDrive\DeskCal Backup se OneDrive è presente, altrimenti Documenti\DeskCal Backup.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const KEEP = 14;

function defaultDir() {
  const od = process.env.OneDrive || process.env.OneDriveConsumer || process.env.OneDriveCommercial;
  if (od && fs.existsSync(od)) return path.join(od, 'DeskCal Backup');
  return path.join(app.getPath('documents'), 'DeskCal Backup');
}

function dirFor(settings) { return settings.backupDir || defaultDir(); }
function isOneDrive(dir) { return /onedrive/i.test(dir); }

function snapshot(data) {
  const copy = JSON.parse(JSON.stringify(data));
  delete copy.accounts; // i token sono legati a questo PC
  copy.settings.bounds = null;
  return { app: 'DeskCal', version: app.getVersion(), createdAt: new Date().toISOString(), data: copy };
}

function run(data, { force = false } = {}) {
  const dir = dirFor(data.settings);
  fs.mkdirSync(dir, { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  const file = path.join(dir, `deskcal-backup-${today}.json`);
  if (!force && fs.existsSync(file) && data.settings.lastBackup?.startsWith(today)) return null;
  fs.writeFileSync(file, JSON.stringify(snapshot(data), null, 2), 'utf8');
  // tieni solo gli ultimi KEEP backup
  const old = fs.readdirSync(dir).filter((f) => /^deskcal-backup-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse().slice(KEEP);
  for (const f of old) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* ignora */ } }
  return file;
}

function read(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const data = raw && raw.app === 'DeskCal' ? raw.data : raw;
  if (!data || !Array.isArray(data.tasks) || !Array.isArray(data.notes) || !data.settings) {
    throw new Error('Il file non è un backup di DeskCal');
  }
  return data;
}

module.exports = { run, read, dirFor, defaultDir, isOneDrive };
