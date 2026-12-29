import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(await readFile(path.join(root, 'data', 'channels.json'), 'utf8'));
const logoDir = path.join(root, 'public', 'logos');
const reportPath = path.join(root, 'data', 'logo-report.json');
const CONCURRENCY = 5;
const MAX_BYTES = 2 * 1024 * 1024;
const USER_AGENT = 'CanaisBR-Addon/1.0';

await mkdir(logoDir, { recursive: true });

function sniffExtension(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf.length >= 6 && ['GIF87a', 'GIF89a'].includes(buf.subarray(0, 6).toString('ascii'))) return 'gif';
  return null;
}

const existingFiles = await readdir(logoDir);
const existing = new Map();
for (const file of existingFiles) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) continue;
  existing.set(path.basename(file, path.extname(file)), file);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchOne(channel) {
  for (const [ext, file] of existing) {
    if (ext !== channel.slug) continue;
    const buf = await readFile(path.join(logoDir, file));
    if (sniffExtension(buf)) return { status: 'skipped', file };
  }

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(channel.logo_source, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Referer: 'https://www.redecanais.am/canais-de-tv/',
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
      });
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        if (res.status === 429 || res.status >= 500) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        break;
      }
      const type = res.headers.get('content-type') || '';
      if (!type.toLowerCase().startsWith('image/')) {
        lastError = `content-type inesperado: ${type || 'ausente'}`;
        break;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) {
        lastError = `arquivo grande demais (${buf.length} bytes)`;
        break;
      }
      const ext = sniffExtension(buf);
      if (!ext) {
        lastError = 'assinatura de imagem não reconhecida';
        break;
      }
      const file = `${channel.slug}.${ext}`;
      await writeFile(path.join(logoDir, file), buf);
      return { status: 'downloaded', file, bytes: buf.length };
    } catch (error) {
      lastError = error?.name === 'AbortError' ? 'timeout' : String(error?.message || error);
      await sleep(600 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: 'failed', error: lastError || 'erro desconhecido' };
}

const results = [];
let cursor = 0;
async function worker() {
  while (cursor < data.channels.length) {
    const index = cursor;
    cursor += 1;
    const channel = data.channels[index];
    const result = await fetchOne(channel);
    results.push({ num: channel.num, slug: channel.slug, name: channel.name, ...result });
    const done = results.length;
    if (done % 40 === 0 || done === data.channels.length) {
      const failed = results.filter((r) => r.status === 'failed').length;
      console.log(`[${done}/${data.channels.length}] logos processados · falhas: ${failed}`);
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
results.sort((a, b) => a.num - b.num);

const downloaded = results.filter((r) => r.status === 'downloaded').length;
const skipped = results.filter((r) => r.status === 'skipped').length;
const failed = results.filter((r) => r.status === 'failed');
const report = {
  downloaded_at: new Date().toISOString(),
  total: results.length,
  downloaded,
  skipped,
  failed: failed.length,
  failures: failed.map(({ num, slug, name, error }) => ({ num, slug, name, error })),
};
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

const logoFiles = (await readdir(logoDir)).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f));
let bytes = 0;
for (const f of logoFiles) bytes += (await stat(path.join(logoDir, f))).size;
console.log(`Concluído: ${downloaded} baixados, ${skipped} reaproveitados, ${failed.length} falhas. ${logoFiles.length} arquivos (${(bytes / 1024 / 1024).toFixed(2)} MB).`);
if (failed.length) {
  console.log('Falhas:', failed.map((f) => `${f.num}:${f.slug} (${f.error})`).join(' | '));
}
