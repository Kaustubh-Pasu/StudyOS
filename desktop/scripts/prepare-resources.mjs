#!/usr/bin/env node
// Stages everything electron-builder needs to bundle into the packaged app.
//
// Run via `npm run prepare-resources` (or automatically as the first step of
// `npm run dist`). Never run as part of `npm start` — dev mode reads
// ../backend and ../frontend/dist directly (see main.js path resolution).
//
// Steps:
//   1. Wipe and recreate desktop/resources/.
//   2. Build the frontend with VITE_API_BASE='' (same-origin relative fetch
//      calls) and copy frontend/dist -> desktop/resources/frontend-dist.
//   3. Copy backend/ -> desktop/resources/backend, excluding node_modules,
//      __tests__, and data (dev-only data must never ship in the bundle),
//      then install production-only dependencies into the staged copy.
//
// Any failure here aborts loudly (non-zero exit) rather than producing a
// half-staged resources/ directory that electron-builder would silently
// package.

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '..');
const resourcesDir = path.join(desktopDir, 'resources');

const frontendDir = path.join(rootDir, 'frontend');
const frontendDistSrc = path.join(frontendDir, 'dist');
const frontendDistDest = path.join(resourcesDir, 'frontend-dist');

const backendDir = path.join(rootDir, 'backend');
const backendDest = path.join(resourcesDir, 'backend');
const BACKEND_EXCLUDES = new Set(['node_modules', '__tests__', 'data']);

function log(message) {
  console.log(`[prepare-resources] ${message}`);
}

function fail(message) {
  console.error(`[prepare-resources] ERROR: ${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  log(`> ${command} ${args.join(' ')}${options.cwd ? `  (cwd: ${options.cwd})` : ''}`);
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

function resetResourcesDir() {
  log(`Removing ${resourcesDir}`);
  fs.rmSync(resourcesDir, { recursive: true, force: true });
  fs.mkdirSync(resourcesDir, { recursive: true });
}

function stageFrontend() {
  if (!fs.existsSync(frontendDir)) {
    fail(`Frontend directory not found at ${frontendDir}`);
  }

  log('Building frontend with VITE_API_BASE="" (same-origin)...');
  run('npm', ['run', 'build'], {
    cwd: frontendDir,
    env: { ...process.env, VITE_API_BASE: '' },
  });

  if (!fs.existsSync(frontendDistSrc)) {
    fail(`Expected frontend build output at ${frontendDistSrc}, but it does not exist`);
  }

  log(`Copying ${frontendDistSrc} -> ${frontendDistDest}`);
  fs.cpSync(frontendDistSrc, frontendDistDest, { recursive: true });
}

function stageBackend() {
  if (!fs.existsSync(backendDir)) {
    fail(`Backend directory not found at ${backendDir}`);
  }

  log(`Copying ${backendDir} -> ${backendDest} (excluding ${[...BACKEND_EXCLUDES].join(', ')})`);
  fs.cpSync(backendDir, backendDest, {
    recursive: true,
    filter: (src) => !BACKEND_EXCLUDES.has(path.basename(src)),
  });

  log('Installing production-only dependencies into staged backend...');
  run('npm', ['install', '--omit=dev'], { cwd: backendDest });
}

function main() {
  resetResourcesDir();
  stageFrontend();
  stageBackend();
  log(`Done. Resources staged at ${resourcesDir}`);
}

try {
  main();
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
