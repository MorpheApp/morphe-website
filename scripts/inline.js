#!/usr/bin/env node

/**
 * Inline small local scripts and images into the HTML files, to save requests
 *
 * Usage: node scripts/inline.js
 */

const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '../public');
const MAX_SCRIPT_SIZE = 10000;
const MAX_IMAGE_SIZE = 4000; // Encoded as a data URI

const IMAGE_TYPES = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp'
};

const isLocal = src => !/^(?:[a-z]+:|\/\/)/i.test(src);
const readLocal = src => fs.readFileSync(path.join(PUBLIC_DIR, src));

function inlineScripts(html) {
  return html.replace(/<script\b([^>]*?)\s+src="([^"]+)"([^>]*)><\/script>/gi, (tag, before, src, after) => {
    if (!isLocal(src)) return tag;

    const code = readLocal(src).toString();
    if (code.length > MAX_SCRIPT_SIZE) return tag;

    // A closing tag inside the code would end the script early
    return `<script${before}${after}>${code.replace(/<\/script>/gi, '<\\/script>')}</script>`;
  });
}

function inlineImages(html) {
  return html.replace(/(<img\b[^>]*?\ssrc=")([^"]+)"/gi, (tag, start, src) => {
    const type = IMAGE_TYPES[path.extname(src).toLowerCase()];
    if (!isLocal(src) || !type) return tag;

    const uri = `data:${type};base64,${readLocal(src).toString('base64')}`;
    return uri.length > MAX_IMAGE_SIZE ? tag : `${start}${uri}"`;
  });
}

for (const file of fs.readdirSync(PUBLIC_DIR).filter(name => name.endsWith('.html'))) {
  const filePath = path.join(PUBLIC_DIR, file);
  const html = fs.readFileSync(filePath, 'utf8');
  // Images first: the code of an inlined script may contain <img> templates
  const inlined = inlineScripts(inlineImages(html));

  fs.writeFileSync(filePath, inlined, 'utf8');
  console.log(`✓ ${file}: ${(html.length / 1024).toFixed(2)} KB → ${(inlined.length / 1024).toFixed(2)} KB`);
}
