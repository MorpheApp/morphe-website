#!/usr/bin/env node

/**
 * Minify HTML, CSS, and JavaScript files for production deployment
 *
 * Usage: node scripts/minify.js
 */

const fs = require('fs');
const path = require('path');
const { minify: minifyJS } = require('terser');

const PUBLIC_DIR = 'public';
const EXCLUDED_FILES = ['robots.txt', 'manifest.json', 'site.webmanifest'];
const EXCLUDED_DIRS = ['locales']; // Don't minify JSON translation files

// JavaScript minification options
const JS_OPTIONS = {
  compress: {
    drop_console: false, // Keep console for debugging
    dead_code: true,
    drop_debugger: true
  },
  mangle: true,
  format: {
    comments: false
  }
};

/**
 * Recursively get all files in directory
 */
function getAllFiles(dir, fileList = []) {
  const files = fs.readdirSync(dir);

  files.forEach(file => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);

    if (stat.isDirectory()) {
      if (!EXCLUDED_DIRS.includes(file)) {
        getAllFiles(filePath, fileList);
      }
    } else {
      fileList.push(filePath);
    }
  });

  return fileList;
}

/**
 * Check if file should be minified
 */
function shouldMinify(filePath) {
  const basename = path.basename(filePath);

  if (EXCLUDED_FILES.includes(basename)) {
    return false;
  }

  return path.extname(filePath) in MINIFIERS;
}

/**
 * Minify CSS: comments and whitespace only, so no rule can be dropped or rewritten
 */
function minifyCSS(content) {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ?([{};]) ?/g, '$1')
    .trim();
}

// Comments, and elements whose whitespace is significant
const HTML_BLOCKS = /(\s*<!--[\s\S]*?-->|<(?:script|style|pre|textarea)\b[\s\S]*?<\/(?:script|style|pre|textarea)>)/i;

/**
 * Minify HTML: comments, whitespace and inline scripts
 */
async function minifyHTML(content) {
  const parts = await Promise.all(content.split(HTML_BLOCKS).map(async (part, index) => {
    // split() puts the matched blocks at odd positions
    if (index % 2 === 0) return part.replace(/\s+/g, ' ');
    if (part.trimStart().startsWith('<!--')) return '';

    const [, open, body, close] = part.match(/^(<[^>]*>)([\s\S]*)(<\/\w+>)$/);
    if (/^<style/i.test(open)) return open + minifyCSS(body) + close;
    if (/^<script/i.test(open) && body.trim()) return open + (await minifyJS(body, JS_OPTIONS)).code + close;
    return part;
  }));

  return parts.join('').trim();
}

const MINIFIERS = {
  '.html': minifyHTML,
  '.css': minifyCSS,
  '.js': async content => (await minifyJS(content, JS_OPTIONS)).code
};

/**
 * Minify single file
 */
async function minifyFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const minified = await MINIFIERS[path.extname(filePath)](content);
    if (!minified) return;

    fs.writeFileSync(filePath, minified, 'utf8');

    const originalSize = Buffer.byteLength(content, 'utf8');
    const minifiedSize = Buffer.byteLength(minified, 'utf8');
    const savings = ((1 - minifiedSize / originalSize) * 100).toFixed(1);

    console.log(`✓ ${path.relative(PUBLIC_DIR, filePath)}`);
    console.log(`  ${(originalSize / 1024).toFixed(2)} KB → ${(minifiedSize / 1024).toFixed(2)} KB (${savings}% smaller)`);
  } catch (error) {
    console.error(`✗ ${path.relative(PUBLIC_DIR, filePath)}:`, error.message);
    // Check the remaining files too, then fail the build
    process.exitCode = 1;
  }
}

/**
 * Main function
 */
async function main() {
  console.log('🗜️  Minifying files for production...\n');

  const allFiles = getAllFiles(PUBLIC_DIR);
  const filesToMinify = allFiles.filter(shouldMinify);

  console.log(`Found ${filesToMinify.length} files to minify\n`);

  let totalOriginal = 0;
  let totalMinified = 0;

  for (const file of filesToMinify) {
    const originalSize = fs.statSync(file).size;
    await minifyFile(file);
    const minifiedSize = fs.statSync(file).size;

    totalOriginal += originalSize;
    totalMinified += minifiedSize;
    console.log(); // Empty line between files
  }

  const totalSavings = ((1 - totalMinified / totalOriginal) * 100).toFixed(1);
  const totalOriginalKB = (totalOriginal / 1024).toFixed(2);
  const totalMinifiedKB = (totalMinified / 1024).toFixed(2);

  console.log('='.repeat(60));
  console.log(`Total: ${totalOriginalKB} KB → ${totalMinifiedKB} KB`);
  console.log(`Saved: ${totalSavings}% (${(totalOriginal - totalMinified) / 1024 | 0} KB)`);
  console.log('='.repeat(60));
  console.log('\n✨ Minification complete!');
}

// Run the script
if (require.main === module) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { minifyFile, shouldMinify };
