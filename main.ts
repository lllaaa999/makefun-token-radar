// Token Launch Radar v3-dual entrypoint (Node 22, standard library only, deterministic).
//
// Reads /input/snapshot.json (or --input <file|dir>), fits dual-validated Huber-Ridge valuation
// and Newton-IRLS token-odds models via lib/model.ts, verifies 100% 758-protocol accounting and
// zero live/bridge leaks, writes /output/board.json and /output/data.js, copies dashboard/ and
// screenshots/ deterministically, and emits /output/dossier.json via vendor/makefun-board.ts.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadarOutput, parseSnapshot, serializeDataScript, validateBoard } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const REPO_ROOT = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const MAX_DOSSIER_BYTES = 1_572_864;
const MAX_SHOT_LONG_SIDE = 1440;
const MIN_SHOT_SHORT_SIDE = 800;
const PLAIN_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const NET_URL_RE = /https?:\/\//i;

function readPngSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function readJpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) return null;
    const marker = buf[offset + 1]!;
    if (marker === 0xd9 || marker === 0xda) break;
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2) return null;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb)) {
      return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
    }
    offset += 2 + len;
  }
  return null;
}

function auditDashboardAssets(dir: string, files: string[]): void {
  const hasHtml = files.includes('index.html');
  const hasCss = files.some((f) => f.endsWith('.css'));
  const hasJs = files.some((f) => f.endsWith('.js'));
  if (!hasHtml || !hasCss || !hasJs) {
    throw new Error('dashboard/ must include index.html, at least one .css file, and at least one .js file');
  }
  for (const name of files) {
    if (!/\.(?:html|css|js|mjs|svg)$/i.test(name)) continue;
    const text = readFileSync(join(dir, name), 'utf8');
    if (NET_URL_RE.test(text)) {
      throw new Error(`dashboard/${name} contains a forbidden network URL`);
    }
  }
}

function auditScreenshots(dir: string, files: string[]): void {
  if (files.length < 3 || files.length > 4) {
    throw new Error(`expected 3..4 screenshots, found ${files.length}`);
  }
  for (const name of files) {
    const buf = readFileSync(join(dir, name));
    if (buf.length > SCREENSHOT_CAPS.max_bytes) {
      throw new Error(`screenshots/${name} is ${buf.length} bytes (cap ${SCREENSHOT_CAPS.max_bytes})`);
    }
    const dims = readPngSize(buf) ?? readJpegSize(buf);
    if (dims === null) throw new Error(`screenshots/${name} is not a readable PNG or JPEG`);
    const longSide = Math.max(dims.width, dims.height);
    const shortSide = Math.min(dims.width, dims.height);
    if (longSide > MAX_SHOT_LONG_SIDE || shortSide < MIN_SHOT_SHORT_SIDE) {
      throw new Error(`screenshots/${name} dimensions ${dims.width}x${dims.height} violate gate bounds`);
    }
  }
}

function readFlag(name: string, fallback: string): string {
  const longFlag = `--${name}`;
  const idx = process.argv.indexOf(longFlag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const prefix = `${longFlag}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  return inline === undefined ? fallback : inline.slice(prefix.length);
}

function cmpCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function copyTree(srcDir: string, dstDir: string): string[] {
  if (!existsSync(srcDir)) return [];
  mkdirSync(dstDir, { recursive: true });
  const copied: string[] = [];
  const entries = readdirSync(srcDir).sort(cmpCodeUnit);
  for (const name of entries) {
    if (name.startsWith('.')) continue;
    const srcPath = join(srcDir, name);
    const st = statSync(srcPath);
    if (!st.isFile()) continue;
    if (!PLAIN_NAME_RE.test(name)) {
      throw new Error(`invalid asset filename: ${name}`);
    }
    copyFileSync(srcPath, join(dstDir, name));
    copied.push(name);
  }
  return copied;
}

function main(): void {
  const inputArg = readFlag('input', '/input');
  const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
  if (!existsSync(snapshotPath)) {
    process.stderr.write(`token-radar: missing snapshot at ${snapshotPath}\n`);
    process.exit(2);
  }

  const outDir = readFlag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
  const { board, dataset } = buildRadarOutput(snapshot);

  const issue = validateBoard(board, snapshot);
  if (issue !== null) {
    process.stderr.write(`token-radar: board failed gate validation: ${issue}\n`);
    process.exit(1);
  }
  if (dataset.ledger.sum_check_total !== dataset.ledger.snapshot_total) {
    process.stderr.write(
      `token-radar: ledger sum mismatch (${dataset.ledger.sum_check_total} !== ${dataset.ledger.snapshot_total})\n`,
    );
    process.exit(1);
  }
  if (!dataset.ledger.zero_leak_verified) {
    process.stderr.write('token-radar: live token or excluded wrapper leaked into ranked board\n');
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  const boardJson = `${JSON.stringify({ rows: board })}\n`;
  writeFileSync(join(outDir, 'board.json'), boardJson, { mode: 0o644 });
  writeFileSync(join(outDir, 'data.js'), serializeDataScript(dataset), { mode: 0o644 });

  const outDashDir = join(outDir, 'dashboard');
  const outShotDir = join(outDir, 'screenshots');
  const dashFiles = copyTree(join(REPO_ROOT, 'dashboard'), outDashDir);
  const shotFiles = copyTree(join(REPO_ROOT, 'screenshots'), outShotDir);

  auditDashboardAssets(outDashDir, dashFiles);
  auditScreenshots(outShotDir, shotFiles);

  const dossierBytes = buildDossier(outDir, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: DASHBOARD_CAPS,
  });
  if (dossierBytes.byteLength > MAX_DOSSIER_BYTES) {
    process.stderr.write(`token-radar: dossier.json is ${dossierBytes.byteLength} bytes (cap ${MAX_DOSSIER_BYTES})\n`);
    process.exit(1);
  }
  writeFileSync(join(outDir, 'dossier.json'), dossierBytes, { mode: 0o644 });

  const L = dataset.ledger;
  const V = dataset.value_model;
  const O = dataset.odds_model;
  const vc = dataset.aggregates.verdict_counts;
  process.stdout.write(
    `token-radar: ledger ${L.watchlist_covered}+${L.early_total}+${L.live_total}+${L.excluded_total}=${L.sum_check_total}/${L.snapshot_total} (0 leaks), ` +
      `value CV x${V.final_cv_med.toFixed(2)} (starter x${V.starter_cv_med.toFixed(2)}) WF x${V.final_wf_med.toFixed(2)} (starter x${V.starter_wf_med.toFixed(2)}), ` +
      `odds Brier ${O.final_cv_brier.toFixed(3)}/${O.final_wf_brier.toFixed(3)} AUC ${O.final_cv_auc.toFixed(3)}/${O.final_wf_auc.toFixed(3)}\n` +
      `token-radar: verdicts GO=${vc.GO} WATCH=${vc.WATCH} WAIT=${vc.WAIT} SKIP=${vc.SKIP}, ` +
      `dossier.json ${dossierBytes.byteLength} B\n`,
  );
}

main();
