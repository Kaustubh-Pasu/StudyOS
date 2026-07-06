// StudyOS desktop preload script.
//
// Runs in an isolated context (contextIsolation: true) with Node integration
// disabled in the renderer. The frontend is a same-origin web app that only
// needs to talk to the backend over relative fetch() calls — it does not
// need any Node or Electron APIs — so this bridge is intentionally minimal
// and read-only.

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('studyos', {
  version: process.versions,
});
