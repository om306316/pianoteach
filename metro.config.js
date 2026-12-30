const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join, relative } = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const name = process.env.KEYFLOW_CONTENT_PACK;
if (name) {
  if (!/^pack-[a-zA-Z0-9]{6}$/.test(name)) throw new Error('Invalid KEYFLOW_CONTENT_PACK name.');
  const url = process.env.EXPO_PUBLIC_KEYFLOW_CONTENT_URL?.trim() ?? '';
  const base = URL.parse(url);
  if (!base || !/^https:\/\/[^/]/i.test(url) || /[\s\\?#]/.test(url) || base.username || base.password) {
    throw new Error('Set EXPO_PUBLIC_KEYFLOW_CONTENT_URL to a public HTTPS base without credentials, query or fragment.');
  }
  const pack = join(__dirname, 'content-packs', name);
  const { source, bundle } = JSON.parse(readFileSync(join(pack, 'pack.json'), 'utf8'));
  const checked = (path, expected) => {
    if (createHash('sha256').update(readFileSync(path)).digest('hex') !== expected) {
      throw new Error(`Stale or modified content pack: ${relative(__dirname, path)}. Generate a new pack.`);
    }
    return path;
  };
  const replacements = new Map();
  const content = join(__dirname, 'content');
  checked(join(content, 'licensing-manifest.json'), source['licensing-manifest.json']);
  for (const file of ['catalogue.json', 'scores.json']) {
    checked(join(content, file), source[file]);
    replacements.set(file, checked(join(pack, 'bundle', file), bundle[file]));
  }
  // A pack built before a lesson was authored may omit its source score.
  const scores = JSON.parse(readFileSync(replacements.get('scores.json'), 'utf8'));
  for (const id of require('./content/learning-path/index.json').arrangements) {
    if (!scores[id]) throw new Error(`Academy requires this arrangement offline: ${id}. Generate a new pack.`);
  }

  config.cacheVersion += `:${name}`;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const result = context.resolveRequest(context, moduleName, platform);
    if (result.type !== 'sourceFile') return result;
    const filePath = replacements.get(relative(content, result.filePath));
    return filePath ? { type: 'sourceFile', filePath } : result;
  };
}

module.exports = config;
