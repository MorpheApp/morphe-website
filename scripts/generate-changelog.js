const fs = require('fs').promises;
const path = require('path');
const https = require('https');

const MANAGER_URL = 'https://raw.githubusercontent.com/MorpheApp/morphe-manager/refs/heads/dev/CHANGELOG.md';
const PATCHES_URL = 'https://raw.githubusercontent.com/MorpheApp/morphe-patches/refs/heads/dev/CHANGELOG.md';
const DESKTOP_URL = 'https://raw.githubusercontent.com/MorpheApp/morphe-desktop/refs/heads/dev/CHANGELOG.md';

function repoUrlFromRaw(rawUrl) {
    const match = rawUrl.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\//);
    if (!match) throw new Error(`Invalid raw GitHub URL: ${rawUrl}`);
    const [, owner, repo] = match;
    return `https://github.com/${owner}/${repo}`;
}

const MANAGER_REPO = repoUrlFromRaw(MANAGER_URL);
const PATCHES_REPO = repoUrlFromRaw(PATCHES_URL);
const DESKTOP_REPO = repoUrlFromRaw(DESKTOP_URL);

const MAX_MANAGER_RELEASES = 10;
const MAX_PATCHES_RELEASES = 10;
const MAX_DESKTOP_RELEASES = 10;
// Per product. Enough for all pre-releases between two stable ones, older changes are in the stable notes
const MAX_DEV_RELEASES = 30;

const categoryConfig = {
    'features': { icon: 'auto_awesome', class: 'icon-added' },
    'new features': { icon: 'auto_awesome', class: 'icon-added' },
    'bug fixes': { icon: 'bug_report', class: 'icon-fixed' },
    'perf': { icon: 'speed', class: 'icon-perf' },
    'performance improvements': { icon: 'speed', class: 'icon-perf' },
    'improvements': { icon: 'speed', class: 'icon-perf' },
    'updated app support': { icon: 'update', class: 'icon-bump' }
};

function fetchUrl(url) {
    return new Promise((resolve, reject) => {
        https.get(url, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
                return;
            }

            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => resolve(data));
        }).on('error', reject);
    });
}

/**
 * Parse version string into comparable parts
 * Returns object with major, minor, patch, and prerelease info
 */
function parseVersion(versionString) {
    const parts = versionString.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
    if (!parts) return null;

    return {
        major: parseInt(parts[1]),
        minor: parseInt(parts[2]),
        patch: parseInt(parts[3]),
        prerelease: parts[4] || null
    };
}

/**
 * Compare two version strings
 * Returns: -1 if a < b, 0 if equal, 1 if a > b
 */
function compareVersions(versionA, versionB) {
    const a = parseVersion(versionA);
    const b = parseVersion(versionB);

    if (!a || !b) return 0;

    // Compare major, minor, patch
    if (a.major !== b.major) return a.major - b.major;
    if (a.minor !== b.minor) return a.minor - b.minor;
    if (a.patch !== b.patch) return a.patch - b.patch;

    // If versions are equal up to patch, handle prerelease
    // Stable versions (no prerelease) come AFTER prereleases
    if (!a.prerelease && !b.prerelease) return 0;
    if (!a.prerelease) return 1;  // a is stable, b is prerelease
    if (!b.prerelease) return -1; // a is prerelease, b is stable

    // Both are prereleases, compare prerelease parts intelligently
    return comparePrereleaseVersions(a.prerelease, b.prerelease);
}

/**
 * Compare prerelease versions intelligently (handles numbers)
 * e.g., "dev.10" > "dev.9", "alpha.2" < "beta.1"
 */
function comparePrereleaseVersions(a, b) {
    const aParts = a.split('.');
    const bParts = b.split('.');

    const maxLen = Math.max(aParts.length, bParts.length);

    for (let i = 0; i < maxLen; i++) {
        const aPart = aParts[i] || '';
        const bPart = bParts[i] || '';

        // Try to parse as numbers
        const aNum = parseInt(aPart);
        const bNum = parseInt(bPart);

        // If both are numbers, compare numerically
        if (!isNaN(aNum) && !isNaN(bNum)) {
            if (aNum !== bNum) return aNum - bNum;
            continue;
        }

        // Otherwise compare as strings
        const strCompare = aPart.localeCompare(bPart);
        if (strCompare !== 0) return strCompare;
    }

    return 0;
}

function parseChangelog(markdown, type) {
    const lines = markdown.split('\n');
    const versions = [];
    let currentVersion = null;
    let currentCategory = null;
    let inCodeBlock = false;

    for (let line of lines) {
        if (line.trim().startsWith('```')) {
            inCodeBlock = !inCodeBlock;
            continue;
        }

        if (inCodeBlock) continue;

        line = line.trim();
        if (!line) continue;

        const versionMatch = line.match(/^#{1,2}\s+(?:app\s+)?\[([^\]]+)\]\(([^)]+)\)\s*\(?([^)]+)\)?/);

        if (versionMatch) {
            if (currentVersion) versions.push(currentVersion);
            const version = versionMatch[1].trim();
            currentVersion = {
                version,
                link: versionMatch[2].trim(),
                date: versionMatch[3].trim(),
                type,
                isDev: version.includes('-dev') || version.includes('-alpha') || version.includes('-beta'),
                categories: {}
            };
            currentCategory = null;
            continue;
        }

        if (!currentVersion) continue;

        const categoryMatch = line.match(/^###\s+(.+)/);
        if (categoryMatch) {
            const categoryName = categoryMatch[1]
                .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '')
                .toLowerCase()
                .trim();
            currentCategory = categoryName;
            if (!currentVersion.categories[categoryName]) {
                currentVersion.categories[categoryName] = [];
            }
            continue;
        }

        if ((line.startsWith('-') || line.startsWith('*')) && currentCategory) {
            let change = line.substring(1).trim();
            change = change.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
            if (change) {
                currentVersion.categories[currentCategory].push(change);
            }
        }
    }

    if (currentVersion) versions.push(currentVersion);
    return versions;
}

function escapeHtml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function parseMarkdown(text) {
    text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // Underscores inside a word belong to a name such as WEB_REMIX
    text = text.replace(/(?<!\w)__(.+?)__(?!\w)/g, '<strong>$1</strong>');
    text = text.replace(/\*(.+?)\*/g, '<em>$1</em>');
    text = text.replace(/(?<!\w)_(.+?)_(?!\w)/g, '<em>$1</em>');
    text = text.replace(/`(.+?)`/g, '<code>$1</code>');
    return text;
}

function parseLinks(text, repoUrl) {
    text = text.replace(/\(#(\d+)\)/g, (match, issue) => {
        return `<a class="change-ref" href="${repoUrl}/issues/${issue}" target="_blank" rel="noopener noreferrer">#${issue}</a>`;
    });

    text = text.replace(/\(([a-f0-9]{7,8})\)/g, (match, commit) => {
        return `<a class="change-ref" href="${repoUrl}/commit/${commit}" target="_blank" rel="noopener noreferrer">${commit}</a>`;
    });

    return text;
}

function generateVersionCard(version, repoUrl) {
    const releaseUrl = `${repoUrl}/releases/tag/v${version.version}`;
    let typeBadge = '';
    if (version.type === 'manager') {
        typeBadge = '<span class="type-badge manager" data-i18n="changelog.filter-manager">Manager</span>';
    } else if (version.type === 'desktop') {
        typeBadge = '<span class="type-badge desktop" data-i18n="changelog.filter-desktop">Desktop</span>';
    } else {
        typeBadge = '<span class="type-badge patches" data-i18n="changelog.filter-patches">Patches</span>';
    }

    let html = `
<div class="version-card" data-type="${version.type}" data-dev="${version.isDev}">
    <div class="version-header">
        <div class="version-title">
            <a href="${escapeHtml(releaseUrl)}" target="_blank" rel="noopener noreferrer" class="version-link">
                v${escapeHtml(version.version)}
            </a>
            ${typeBadge}
        </div>
        <div class="version-date">
            <span class="material-symbols-rounded">calendar_today</span>
            <time class="version-date-text" data-date="${escapeHtml(version.date)}">${escapeHtml(version.date)}</time>
        </div>
    </div>
    <div class="changes-section">`;

    for (const [category, changes] of Object.entries(version.categories)) {
        if (!changes || changes.length === 0) continue;

        const config = categoryConfig[category] || { icon: 'notes', class: 'icon-changed' };
        const categoryTitle = category.charAt(0).toUpperCase() + category.slice(1);

        html += `
        <div class="change-group">
            <div class="change-category">
                <span class="material-symbols-rounded category-icon ${config.class}">${config.icon}</span>
                <span>${escapeHtml(categoryTitle)}</span>
            </div>
            <ul class="change-list">`;

        changes.forEach(change => {
            let formattedChange = escapeHtml(change);
            // Links go last: their target="_blank" would be read as Markdown emphasis
            formattedChange = parseMarkdown(formattedChange);
            formattedChange = parseLinks(formattedChange, repoUrl);
            html += `<li>${formattedChange}</li>`;
        });

        html += `</ul></div>`;
    }

    html += `</div></div>`;
    return html;
}

async function generateChangelog() {
    console.log('📦 Fetching changelogs...');

    const [managerMd, patchesMd, desktopMd] = await Promise.all([
        fetchUrl(MANAGER_URL),
        fetchUrl(PATCHES_URL),
        fetchUrl(DESKTOP_URL)
    ]);

    console.log('📝 Parsing changelogs...');

    const managerVersions = parseChangelog(managerMd, 'manager');
    const patchesVersions = parseChangelog(patchesMd, 'patches');
    const desktopVersions = parseChangelog(desktopMd, 'desktop');

    if ([managerVersions, patchesVersions, desktopVersions].some(versions => versions.length === 0)) {
        throw new Error('A changelog has no releases, its format may have changed');
    }

    function limitStableWithDev(versions, maxStable) {
        const stable = versions
            .filter(v => !v.isDev)
            .sort((a, b) => {
                const dateCompare = new Date(b.date) - new Date(a.date);
                if (dateCompare !== 0) return dateCompare;
                return compareVersions(b.version, a.version);
            })
            .slice(0, maxStable);

        const dev = versions
            .filter(v => v.isDev)
            .sort((a, b) => {
                const dateCompare = new Date(b.date) - new Date(a.date);
                if (dateCompare !== 0) return dateCompare;
                return compareVersions(b.version, a.version);
            })
            .slice(0, MAX_DEV_RELEASES);

        return [...stable, ...dev];
    }

    const limitedManagerVersions = limitStableWithDev(managerVersions, MAX_MANAGER_RELEASES);
    const limitedPatchesVersions = limitStableWithDev(patchesVersions, MAX_PATCHES_RELEASES);
    const limitedDesktopVersions = limitStableWithDev(desktopVersions, MAX_DESKTOP_RELEASES);

    const allVersions = [...limitedManagerVersions, ...limitedPatchesVersions, ...limitedDesktopVersions]
        .sort((a, b) => {
            // First sort by date (newest first)
            const dateCompare = new Date(b.date) - new Date(a.date);
            if (dateCompare !== 0) return dateCompare;

            // If dates are equal, sort by version (newest first)
            return compareVersions(b.version, a.version);
        });

    console.log(`✅ Found ${allVersions.length} releases`);

    let html = '';
    allVersions.forEach(version => {
        let repoUrl = PATCHES_REPO;
        if (version.type === 'manager') repoUrl = MANAGER_REPO;
        else if (version.type === 'desktop') repoUrl = DESKTOP_REPO;
        html += generateVersionCard(version, repoUrl);
    });

    const changelogPath = path.join(__dirname, '../public/changelog.html');
    let template = await fs.readFile(changelogPath, 'utf8');

    template = template.replace('{{CHANGELOG_CONTENT}}', html);

    await fs.writeFile(changelogPath, template, 'utf8');

    console.log('✨ Changelog generated successfully!');
}

generateChangelog().catch(err => {
    console.error('❌ Changelog generation failed:', err.message);
    process.exit(1);
});
