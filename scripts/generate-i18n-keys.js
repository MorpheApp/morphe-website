#!/usr/bin/env node

/**
 * i18n JSON Generator for Morphe
 *
 * This tool extracts all i18n keys from HTML files and generates
 * a base JSON file that can be used for translations.
 *
 * Usage: node scripts/generate-i18n-keys.js
 */

const fs = require('fs');
const path = require('path');
const glob = require('glob');

// Configuration
const HTML_DIR = 'public';
const LOCALES_DIR = 'public/locales';
const LOCALES_CONFIG_PATH = path.join(LOCALES_DIR, 'supported-locales.json');

// Keys used only in JavaScript (not via data-i18n attributes in HTML).
// Registered as null so zombie-key removal keeps them and mergeBaseTranslations
// preserves the manually maintained values in en.json.
const JS_ONLY_KEYS = [
  'hero.title-highlight-youtube',
  'hero.title-highlight-ytmusic',
  'hero.title-highlight-reddit',
  'add-source.blocked-reason-impersonation',
  'add-source.blocked-reason-malware',
  'add-source.blocked-reason-tos',
  'add-source.blocked-reason-dropped',
  'add-source.blocked-reason-test',
  'add-source.blocklist-updated',
  'add-source.desktop-copy-link-done',
  'add-source.desktop-copy-repo-done',
  'changelog.no-results',
  'changelog.no-results-hint',
  'contributors.period-all-time',
  'contributors.period-6-months',
  'contributors.period-3-months',
  'contributors.commits-one',
  'contributors.commits',
  'contributors.github-profile',
];

/**
 * Load supported locales from JSON configuration
 */
function loadSupportedLocales() {
  try {
    const config = JSON.parse(fs.readFileSync(LOCALES_CONFIG_PATH, 'utf8'));
    return {
      baseLocale: config.default,
      locales: config.supported
    };
  } catch (error) {
    console.error(`Error reading ${LOCALES_CONFIG_PATH}:`, error.message);
    console.error('Please ensure supported-locales.json exists in the locales directory');
    process.exit(1);
  }
}

/**
 * Extract all i18n keys from HTML files
 */
function extractKeys() {
  const keys = new Map();
  const htmlFiles = glob.sync(`${HTML_DIR}/**/*.html`);

  console.log(`Found ${htmlFiles.length} HTML files`);

  htmlFiles.forEach(file => {
    const content = fs.readFileSync(file, 'utf8');

    // Extract data-i18n attributes
    // This finds tags with data-i18n and extracts either content="VALUE" (for meta) or the inner text
    const i18nMatches = content.matchAll(/<(\w+)[^>]+data-i18n="([^"]+)"[^>]*>/g);
    for (const match of i18nMatches) {
      const tag = match[1].toLowerCase();
      const key = match[2];
      const tagFull = match[0];
      let defaultValue = key;

      if (tag === 'meta') {
        const contentMatch = tagFull.match(/content="([^"]+)"/);
        if (contentMatch) defaultValue = contentMatch[1];
      } else {
        // Find the inner text after this opening tag
        const remainingContent = content.substring(match.index + tagFull.length);
        const textMatch = remainingContent.match(/^([^<]+)/);
        if (textMatch) defaultValue = textMatch[1];
      }

      if (!keys.has(key)) {
        keys.set(key, defaultValue.trim().replace(/\s+/g, ' '));
      }
    }

    // Extract data-i18n-html attributes (HTML content, e.g. links inside list items)
    const i18nHtmlMatches = content.matchAll(/<(\w+)[^>]+data-i18n-html="([^"]+)"[^>]*>/g);
    for (const match of i18nHtmlMatches) {
      const tagName = match[1];
      const key = match[2];
      const tagFull = match[0];

      // Capture everything between this opening tag and its matching closing tag
      const closingTag = `</${tagName}>`;
      const startIndex = match.index + tagFull.length;
      const endIndex = content.indexOf(closingTag, startIndex);

      if (endIndex !== -1) {
        const defaultValue = content.substring(startIndex, endIndex).trim().replace(/\s+/g, ' ');
        if (!keys.has(key)) {
          keys.set(key, defaultValue);
        }
      } else if (!keys.has(key)) {
        keys.set(key, key);
      }
    }

    // Extract data-i18n-placeholder attributes
    const placeholderMatches = content.matchAll(/<[^>]+data-i18n-placeholder="([^"]+)"[^>]*>/g);
    for (const match of placeholderMatches) {
      const tagFull = match[0];
      const key = match[1];
      // Use a more specific regex to avoid matching data-i18n-placeholder
      const placeholderMatch = tagFull.match(/\splaceholder="([^"]+)"/);
      const defaultValue = placeholderMatch ? placeholderMatch[1] : key;

      if (!keys.has(key)) {
        keys.set(key, defaultValue.trim().replace(/\s+/g, ' '));
      }
    }

    // Extract data-i18n-aria attributes
    const ariaMatches = content.matchAll(/<[^>]+data-i18n-aria="([^"]+)"[^>]*>/g);
    for (const match of ariaMatches) {
      const tagFull = match[0];
      const key = match[1];
      const ariaMatch = tagFull.match(/\saria-label="([^"]+)"/);
      const defaultValue = ariaMatch ? ariaMatch[1] : key;

      if (!keys.has(key)) {
        keys.set(key, defaultValue.trim().replace(/\s+/g, ' '));
      }
    }

    // Extract data-i18n-title attributes
    const titleMatches = content.matchAll(/<[^>]+data-i18n-title="([^"]+)"[^>]*>/g);
    for (const match of titleMatches) {
      const tagFull = match[0];
      const key = match[1];
      const titleMatch = tagFull.match(/\stitle="([^"]+)"/);
      const defaultValue = titleMatch ? titleMatch[1] : key;

      if (!keys.has(key)) {
        keys.set(key, defaultValue.trim().replace(/\s+/g, ' '));
      }
    }

    // Extract data-i18n-link attributes (inline link with %s placeholder)
    // Value cannot be auto-extracted from HTML — it contains %s and lives in en.json manually.
    // We register the key with null so zombie-key removal knows it still exists,
    // but mergeBaseTranslations will skip null and preserve the existing en.json value.
    const i18nLinkMatches = content.matchAll(/data-i18n-link="([^"]+)"/g);
    for (const match of i18nLinkMatches) {
      const key = match[1];
      if (!keys.has(key)) {
        keys.set(key, null);
      }
    }

    // Extract data-i18n-links attributes (multiple inline links with %1, %2, ... placeholders)
    // The main key and per-link text keys ({key}-link1, {key}-link2, ...) all live in en.json manually.
    const i18nLinksMatches = content.matchAll(/data-i18n-links="([^"]+)"/g);
    for (const match of i18nLinksMatches) {
      const key = match[1];
      if (!keys.has(key)) {
        keys.set(key, null);
      }
      // Parse data-i18n-links-data to register link text keys as null sentinels
      const dataAttrRegex = new RegExp(`data-i18n-links="${key}"[^>]*data-i18n-links-data='([^']+)'`);
      const dataMatch = dataAttrRegex.exec(content);
      if (dataMatch) {
        try {
          const links = JSON.parse(dataMatch[1]);
          links.forEach((_, index) => {
            const linkKey = `${key}-link${index + 1}`;
            if (!keys.has(linkKey)) {
              keys.set(linkKey, null);
            }
          });
        } catch (e) { /* ignore parse errors */ }
      }
    }
  });

  // Register JS-only keys (used in scripts, not via data-i18n attributes).
  // null = manually managed in en.json; zombie-key removal will preserve them.
  JS_ONLY_KEYS.forEach(key => {
    if (!keys.has(key)) keys.set(key, null);
  });

  return keys;
}

/**
 * Convert flat keys to nested object structure
 * Example: "nav.home" => { nav: { home: "value" } }
 */
function keysToNestedObject(keys) {
  const result = {};

  keys.forEach((value, key) => {
    // null means "key exists but value is managed manually in en.json"
    // We still include it in the nested structure so removeZombieKeys doesn't treat it as a zombie.
    // mergeBaseTranslations will skip null values and preserve the existing en.json value.

    const parts = key.split('.');
    let current = result;

    parts.forEach((part, index) => {
      if (index === parts.length - 1) {
        current[part] = value;
      } else {
        if (!current[part]) {
          current[part] = {};
        }
        current = current[part];
      }
    });
  });

  return result;
}

/**
 * Merge for base locale - always overwrites existing values from HTML
 * so that edits to default text in HTML are reflected in en.json
 */
function mergeBaseTranslations(existing, newKeys) {
  const result = { ...existing };
  Object.keys(newKeys).forEach(key => {
    if (key === 'testimonials' && existing.testimonials) {
      result.testimonials = existing.testimonials;
      return;
    }
    if (newKeys[key] === null) {
      // null means value is manually managed in en.json — preserve existing value
    } else if (typeof newKeys[key] === 'object' && !Array.isArray(newKeys[key])) {
      if (!result[key] || typeof result[key] !== 'object') result[key] = {};
      result[key] = mergeBaseTranslations(result[key], newKeys[key]);
    } else {
      result[key] = newKeys[key]; // always overwrite — HTML is source of truth
    }
  });
  return result;
}

/**
 * Merge new keys with existing translations
 * Preserves existing translations and adds new keys
 */
function mergeTranslations(existing, newKeys) {
  const result = { ...existing };

  Object.keys(newKeys).forEach(key => {
    // Preserve testimonials section
    if (key === 'testimonials' && existing.testimonials) {
      result.testimonials = existing.testimonials;
      return;
    }

    if (newKeys[key] === null) {
      // null = manually managed (e.g. data-i18n-link/links) — don't add placeholder, preserve existing
    } else if (typeof newKeys[key] === 'object' && !Array.isArray(newKeys[key])) {
      if (!result[key] || typeof result[key] !== 'object') {
        result[key] = {};
      }
      result[key] = mergeTranslations(result[key], newKeys[key]);
    } else {
      // Only add if key doesn't exist (preserve existing translations)
      if (!result.hasOwnProperty(key)) {
        result[key] = newKeys[key];
      }
    }
  });

  return result;
}

/**
 * Remove zombie keys that no longer exist in HTML
 */
function removeZombieKeys(existing, newKeys) {
  const result = {};

  Object.keys(existing).forEach(key => {
    // Preserve testimonials section
    if (key === 'testimonials') {
      result.testimonials = existing.testimonials;
      return;
    }

    if (newKeys.hasOwnProperty(key)) {
      if (newKeys[key] !== null && typeof newKeys[key] === 'object' && typeof existing[key] === 'object') {
        result[key] = removeZombieKeys(existing[key], newKeys[key]);
      } else {
        // null means manually managed — preserve existing value as-is
        result[key] = existing[key];
      }
    }
    // If key doesn't exist in newKeys, it's a zombie - don't include it
  });

  return result;
}

/**
 * Generate or update locale files
 */
function generateLocaleFiles(keys, baseLocale, locales) {
  // Create locales directory if it doesn't exist
  if (!fs.existsSync(LOCALES_DIR)) {
    fs.mkdirSync(LOCALES_DIR, { recursive: true });
  }

  const nestedKeys = keysToNestedObject(keys);

  locales.forEach(locale => {
    const filePath = path.join(LOCALES_DIR, `${locale.code}.json`);
    let translations = {};

    // Load existing translations if file exists
    if (fs.existsSync(filePath)) {
      try {
        translations = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        console.log(`Loaded existing translations for ${locale.name} (${locale.code})`);
      } catch (error) {
        console.error(`Error reading ${filePath}:`, error.message);
      }
    }

    // Preserve testimonials section for ALL locales
    const existingTestimonials = translations.testimonials;

    // For base locale (English), use extracted values
    if (locale.code === baseLocale) {
      // Merge new keys with existing translations
      translations = mergeBaseTranslations(translations, nestedKeys);
      // Remove zombie keys
      translations = removeZombieKeys(translations, nestedKeys);
    } else {
      // For other locales, preserve existing translations and add new keys as placeholders
      const placeholders = JSON.parse(JSON.stringify(nestedKeys)); // Deep clone
      translations = mergeTranslations(translations, placeholders);
      translations = removeZombieKeys(translations, nestedKeys);
    }

    // Restore testimonials section if it existed
    if (existingTestimonials) {
      translations.testimonials = existingTestimonials;
    }

    // Write updated translations
    fs.writeFileSync(
      filePath,
      JSON.stringify(translations, null, 2) + '\n',
      'utf8'
    );

    console.log(`✓ Generated ${filePath}`);
  });
}

/**
 * Generate lang-preload.js file
 * This prevents language flash on page load
 */
function generateLangPreloadScript() {
  const { baseLocale, locales } = loadSupportedLocales();
  const localeCodes = locales.map(l => `'${l.code}'`).join(', ');

  const script = `// Language Preloader - prevents flash of wrong language
// This must be loaded synchronously in <head> before any content renders
// AUTO-GENERATED - DO NOT EDIT MANUALLY
// Run 'node scripts/generate-i18n-keys.js' to update this file

(function() {
    'use strict';

    const SUPPORTED_LOCALES = [${localeCodes}];

    const STORAGE_KEY = 'morphe-language';

    try {
        let lang = '${baseLocale}';

        // Check saved preference
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved && SUPPORTED_LOCALES.includes(saved)) {
            lang = saved;
        } else {
            // Detect from browser
            const browserLang = navigator.language;

            if (SUPPORTED_LOCALES.includes(browserLang)) {
                lang = browserLang;
            } else {
                const base = browserLang.split('-')[0];
                const regional = SUPPORTED_LOCALES.find(l => l.startsWith(base + '-'));

                if (regional) {
                    lang = regional;
                } else if (SUPPORTED_LOCALES.includes(base)) {
                    lang = base;
                }
            }
        }

        // Set language attribute immediately
        document.documentElement.lang = lang;

        // Set direction (RTL/LTR)
        const rtlLanguages = ['ar', 'he', 'fa', 'ur'];
        const baseLang = lang.split('-')[0];
        document.documentElement.dir = rtlLanguages.includes(baseLang) ? 'rtl' : 'ltr';

        // Hide content until i18n loads; the HTML already ships in English
        if (lang !== 'en') document.documentElement.classList.add('i18n-loading');

    } catch (e) {
        console.error('Language preload failed:', e);
    }
})();
`;

  // Ensure js directory exists
  const jsDir = path.join(HTML_DIR, 'js');
  if (!fs.existsSync(jsDir)) {
    fs.mkdirSync(jsDir, { recursive: true });
  }

  const outputPath = path.join(jsDir, 'lang-preload.js');
  fs.writeFileSync(outputPath, script, 'utf8');
  console.log(`✓ Generated ${outputPath}`);
}

/**
 * Main function
 */
function main() {
  console.log('Loading supported locales configuration...\n');

  const { baseLocale, locales } = loadSupportedLocales();
  console.log(`Base locale: ${baseLocale}`);
  console.log(`Supported locales: ${locales.length}`);

  console.log('\nExtracting i18n keys from HTML files...\n');

  const keys = extractKeys();
  console.log(`\nFound ${keys.size} unique translation keys`);

  console.log('\nGenerating locale files...\n');
  generateLocaleFiles(keys, baseLocale, locales);

  console.log('\nGenerating lang-preload.js...');
  generateLangPreloadScript();

  console.log('\n✓ Done! All locale files have been updated.');
  console.log('\nNext steps:');
  console.log('1. Review generated files in public/locales/');
  console.log('2. Translate new files in public/locales/ into appropriate language');
  console.log('\nTo add new locales, edit public/locales/supported-locales.json');
}

// Run the script
if (require.main === module) {
  main();
}

module.exports = { extractKeys, keysToNestedObject, mergeTranslations, removeZombieKeys };
