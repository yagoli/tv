import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif)$/i;
const FALLBACK_LOGO = '_fallback.svg';

/**
 * Carrega a base de canais e resolve o arquivo local de cada logo.
 * A fonte original (URL remota) permanece em logo_source para auditoria.
 */
export async function loadAddonData(rootDir = DEFAULT_ROOT) {
  const dataPath = path.join(rootDir, 'data', 'channels.json');
  const data = JSON.parse(await readFile(dataPath, 'utf8'));

  let logoFiles = [];
  try {
    logoFiles = await readdir(path.join(rootDir, 'public', 'logos'));
  } catch {
    logoFiles = [];
  }

  const logoBySlug = new Map();
  for (const file of logoFiles) {
    if (!IMAGE_EXT_RE.test(file)) continue;
    logoBySlug.set(path.basename(file, path.extname(file)), file);
  }

  const attachLogo = (channel) => ({
    ...channel,
    logo: logoBySlug.get(channel.slug) ?? FALLBACK_LOGO,
  });

  return {
    ...data,
    channels: data.channels.map(attachLogo),
    offline: (data.offline ?? []).map(attachLogo),
  };
}
