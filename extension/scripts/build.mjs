// Builds the extension for Chrome (and Edge, Brave, Opera) and Firefox into dist/chrome and dist/firefox.
//   node scripts/build.mjs           production build
//   node scripts/build.mjs --test    adds test hooks (never ship this)
//   node scripts/build.mjs --zip     production build plus dist/steadfast-<browser>-<version>.zip
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const args = new Set(process.argv.slice(2));
const test = args.has('--test');
const zip = args.has('--zip');
if (test && zip) throw new Error('Refusing to package a test build.');

const MODEL = 'mobilenet_v2_mid';

function manifest(target) {
  const m = {
    manifest_version: 3,
    name: '__MSG_name__',
    short_name: 'Steadfast',
    description: '__MSG_description__',
    version: pkg.version,
    default_locale: 'en',
    icons: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' },
    action: { default_title: '__MSG_action__', default_popup: 'popup.html', default_icon: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' } },
    options_ui: { page: 'popup.html?page=options', open_in_tab: true },
    permissions: ['storage', 'declarativeNetRequest', 'webNavigation', 'alarms'],
    host_permissions: ['<all_urls>'],
    content_scripts: [
      {
        matches: ['<all_urls>'],
        js: ['content.js'],
        css: ['content.css'],
        run_at: 'document_start',
        all_frames: true,
        match_about_blank: true,
      },
    ],
    storage: { managed_schema: 'schema.json' },
    incognito: 'spanning',
  };
  if (target === 'chrome') {
    m.permissions.push('offscreen');
    m.background = { service_worker: 'background.js' };
    m.minimum_chrome_version = '120';
    m.content_scripts[0].match_origin_as_fallback = true;
  } else {
    m.background = { scripts: ['background.js'] };
    m.browser_specific_settings = {
      gecko: {
        id: 'extension@steadfast-app.org',
        strict_min_version: '140.0',
        // Nothing leaves the device.
        data_collection_permissions: { required: ['none'] },
      },
      // Firefox for Android runs it too, which covers Android phones and tablets.
      gecko_android: { strict_min_version: '142.0' },
    };
  }
  return m;
}

/** The model ships inside nsfwjs as base64 in JS modules; write it out as the plain files TensorFlow.js loads. */
function writeModel(dir) {
  // The package's exports map hides dist/models, so find the package folder and go from there.
  const entry = require.resolve('nsfwjs'); // .../nsfwjs/dist/cjs/index.js
  const pkgDir = entry.slice(0, entry.lastIndexOf(`${path.sep}dist${path.sep}`));
  const src = path.join(pkgDir, 'dist', 'models', MODEL);
  const out = path.join(dir, 'model');
  fs.mkdirSync(out, { recursive: true });
  const json = require(path.join(src, 'model.min.js'));
  fs.writeFileSync(path.join(out, 'model.json'), JSON.stringify(json));
  for (const group of json.weightsManifest) {
    for (const shard of group.paths) {
      const base64 = require(path.join(src, `${shard}.min.js`));
      fs.writeFileSync(path.join(out, shard), Buffer.from(base64, 'base64'));
    }
  }
}

function copyStatic(dir, target) {
  const from = path.join(root, 'static');
  for (const entry of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const rel = path.relative(from, path.join(entry.parentPath ?? entry.path, entry.name));
    if (target === 'firefox' && rel === 'offscreen.html') continue;
    if (rel === 'shadow.css') continue; // bundled into content.js
    fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
    fs.copyFileSync(path.join(from, rel), path.join(dir, rel));
  }
}

async function bundle(dir, target) {
  const entries = {
    background: `src/background/${target}.ts`,
    content: 'src/content/content.ts',
    popup: 'src/pages/popup.ts',
    blocked: 'src/pages/blocked.ts',
  };
  if (target === 'chrome') entries.offscreen = 'src/classifier/offscreen.ts';
  await build({
    absWorkingDir: root,
    entryPoints: entries,
    outdir: dir,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: target === 'chrome' ? 'chrome120' : 'firefox140',
    minify: !test,
    legalComments: 'external',
    loader: { '.css': 'text' },
    define: { __TARGET__: JSON.stringify(target), __TEST__: String(test), 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
}

// Minimal zip writer (deflate), so packaging needs no extra tools on any OS.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function writeZip(dir, file) {
  const files = fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/'))
    .sort();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const name of files) {
    const data = fs.readFileSync(path.join(dir, name));
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0x00210000, 10); // 1980-01-01, fixed so builds are reproducible
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, deflated);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(0x00210000, 12);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(deflated.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += local.length + nameBuf.length + deflated.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...parts, centralBuf, end]));
}

for (const target of ['chrome', 'firefox']) {
  const dir = path.join(root, 'dist', target);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  copyStatic(dir, target);
  writeModel(dir);
  await bundle(dir, target);
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest(target), null, 2)}\n`);
  if (zip) {
    const file = path.join(root, 'dist', `steadfast-${target}-${pkg.version}.zip`);
    writeZip(dir, file);
    console.log(`packaged ${path.relative(root, file)}`);
  }
  console.log(`built dist/${target}${test ? ' (test build)' : ''}`);
}
