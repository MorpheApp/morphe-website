// Morphe contributors grid & contribution summary popout
(function () {
    'use strict';

    const API_URL = 'https://api.morphe.software/v2';
    const GITHUB_ORG = 'MorpheApp';
    const FETCH_TIMEOUT_MS = 5000;
    const MAX_SHIFT_ROWS = 6;
    const CARD_MARGIN = 12;
    const CARD_GAP = 10;
    const ARROW_INSET = 22;
    const TINTS = 6;

    const PERIODS = [
        { key: 'contributors', labelKey: 'contributors.period-all-time', fallback: 'All time' },
        { key: 'contributors_6_months', labelKey: 'contributors.period-6-months', fallback: 'Last 6 months' },
        { key: 'contributors_3_months', labelKey: 'contributors.period-3-months', fallback: 'Last 3 months' }
    ];

    // Locales served at /people-summaries/<locale>.json (default variant first per language)
    const SUMMARY_LOCALES = [
        'af-ZA', 'ar-SA', 'az-AZ', 'be-BY', 'bg-BG', 'bn-BD', 'bs-BA', 'ca-ES', 'ckb-IR', 'cs-CZ',
        'da-DK', 'de-DE', 'el-GR', 'es-ES', 'et-EE', 'eu-ES', 'fa-IR', 'fi-FI', 'fil-PH', 'fr-FR',
        'ga-IE', 'gl-ES', 'hr-HR', 'hu-HU', 'in-ID', 'is-IS', 'it-IT', 'iw-IL', 'ja-JP', 'kk-KZ',
        'kmr-TR', 'ko-KR', 'ky-KG', 'lo-LA', 'lt-LT', 'lv-LV', 'mk-MK', 'mn-MN', 'mr-IN', 'ms-MY',
        'nb-NO', 'nl-NL', 'pl-PL', 'pt-BR', 'pt-PT', 'ro-RO', 'ru-RU', 'sk-SK', 'sl-SI', 'sq-AL',
        'sr-SP', 'sr-CS', 'sv-SE', 'sw-KE', 'th-TH', 'tr-TR', 'uk-UA', 'ur-IN', 'uz-UZ', 'vi-VN',
        'zh-CN', 'zh-TW', 'zu-ZA'
    ];

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const state = {
        periods: [],
        activePeriodIndex: 0,
        rawDetails: null,
        summaryTranslations: {},
        currentLang: null,
        card: null,
        arrow: null,
        grid: null,
        currentPerson: null
    };

    function getCurrentLang() {
        return window.i18n?.getCurrentLanguage?.() || document.documentElement.lang || navigator.language || 'en';
    }

    function t(key, fallback, params) {
        const translated = window.i18n?.translate?.(key);
        let text = (translated && translated !== key) ? translated : fallback;
        if (params && typeof text === 'string') {
            Object.keys(params).forEach(param => {
                text = text.replace(new RegExp(`\\{\\{${param}\\}\\}`, 'g'), params[param]);
            });
        }
        return text;
    }

    function safeUrl(url) {
        if (typeof url !== 'string') return null;
        const trimmed = url.trim();
        return (trimmed.startsWith('https://') || trimmed.startsWith('http://')) ? trimmed : null;
    }

    function parseTag(tag) {
        const parts = String(tag || 'en').replace(/_/g, '-').split('-');
        const language = (parts[0] || 'en').toLowerCase();
        let script = '';
        let country = '';

        for (let i = 1; i < parts.length; i++) {
            const part = parts[i];
            if (part.length === 4 && /^[a-zA-Z]+$/.test(part)) {
                script = part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
            } else if ((part.length === 2 && /^[a-zA-Z]+$/.test(part)) || (part.length === 3 && /^\d+$/.test(part))) {
                country = part.toUpperCase();
                break;
            }
        }
        return { language, script, country };
    }

    function summaryLocale(langTag) {
        const parsed = parseTag(langTag);
        let language = parsed.language;
        if (language === 'he') language = 'iw';
        else if (language === 'id') language = 'in';
        else if (language === 'tl') language = 'fil';

        if (language === 'en') return null;

        if (language === 'zh') {
            const traditional = parsed.script === 'Hant' ||
                (!parsed.script && (parsed.country === 'TW' || parsed.country === 'HK' || parsed.country === 'MO'));
            return traditional ? 'zh-TW' : 'zh-CN';
        }
        if (language === 'sr') {
            return parsed.script === 'Latn' ? 'sr-CS' : 'sr-SP';
        }

        const prefix = `${language}-`;
        let fallback = null;
        for (const candidate of SUMMARY_LOCALES) {
            if (!candidate.startsWith(prefix)) continue;
            if (parsed.country && candidate.endsWith(`-${parsed.country}`)) {
                return candidate;
            }
            if (!fallback) fallback = candidate;
        }
        return fallback;
    }

    function fetchJson(path) {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;

        return fetch(`${API_URL}${path}`, controller ? { signal: controller.signal } : undefined)
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json();
            })
            .finally(() => {
                if (timer) clearTimeout(timer);
            });
    }

    function fetchSummaryTranslations(langTag) {
        const locale = summaryLocale(langTag);
        if (!locale) return Promise.resolve({});

        return fetchJson(`/people-summaries/${encodeURIComponent(locale)}.json`)
            .then(json => {
                if (!json || typeof json !== 'object') return {};
                const translations = {};
                Object.keys(json).forEach(periodKey => {
                    const logins = json[periodKey];
                    if (!logins || typeof logins !== 'object') return;
                    const byLogin = {};
                    Object.keys(logins).forEach(login => {
                        const lines = parseLines(logins[login]);
                        if (lines.length > 0) byLogin[login] = lines;
                    });
                    translations[periodKey] = byLogin;
                });
                return translations;
            })
            .catch(() => ({}));
    }

    function parseLines(value) {
        if (!Array.isArray(value)) return [];
        const lines = [];
        for (const item of value) {
            if (typeof item !== 'string') continue;
            const line = item.trim();
            if (line) lines.push(line);
        }
        return lines;
    }

    function parsePeople(array) {
        if (!Array.isArray(array)) return [];
        const people = [];
        for (const item of array) {
            if (!item || typeof item !== 'object') continue;
            const url = safeUrl(item.url);
            if (!url || typeof item.name !== 'string' || !item.name.trim()) continue;
            people.push({
                name: item.name,
                url,
                avatar: safeUrl(item.avatar)
            });
        }
        return people;
    }

    function parseContribution(raw, translatedLines) {
        if (!raw || typeof raw !== 'object') return null;
        return {
            summary: (translatedLines && translatedLines.length > 0) ? translatedLines : parseLines(raw.summary),
            commits: typeof raw.commits === 'number' && Number.isFinite(raw.commits) ? Math.max(0, Math.floor(raw.commits)) : 0,
            repos: parseLines(raw.repos),
            first: typeof raw.first === 'string' && raw.first ? raw.first : null,
            latest: typeof raw.latest === 'string' && raw.latest ? raw.latest : null
        };
    }

    function getContribution(periodKey, login) {
        if (!state.rawDetails || typeof state.rawDetails !== 'object') return null;
        const periodDetails = state.rawDetails[periodKey];
        if (!periodDetails || typeof periodDetails !== 'object') return null;
        if (!Object.prototype.hasOwnProperty.call(periodDetails, login)) return null;
        const translatedPeriod = state.summaryTranslations[periodKey];
        const translatedLines = translatedPeriod && Object.prototype.hasOwnProperty.call(translatedPeriod, login)
            ? translatedPeriod[login]
            : null;
        return parseContribution(periodDetails[login], translatedLines);
    }

    function commitsUrl(login, contribution) {
        const parts = [`author:${login}`];
        if (contribution.first) {
            const firstDate = new Date(contribution.first);
            if (!Number.isNaN(firstDate.getTime())) {
                // One day early, since GitHub dates commits in the author's local timezone
                firstDate.setUTCDate(firstDate.getUTCDate() - 1);
                parts.push(`author-date:>=${firstDate.toISOString().slice(0, 10)}`);
            }
        }
        if (contribution.repos.length > 0) {
            contribution.repos.forEach(repo => {
                parts.push(`repo:${GITHUB_ORG}/${repo}`);
            });
        } else {
            parts.push(`org:${GITHUB_ORG}`);
        }
        return `https://github.com/search?q=${encodeURIComponent(parts.join(' '))}&type=commits&s=author-date&o=desc`;
    }

    function formatCommits(count, lang) {
        let formatted = String(count);
        try {
            formatted = new Intl.NumberFormat(lang).format(count);
        } catch { /* keep plain count */ }

        let isOne = count === 1;
        try {
            if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
                isOne = new Intl.PluralRules(lang).select(count) === 'one';
            }
        } catch { /* fall back to count === 1 */ }

        return t(
            isOne ? 'contributors.commits-one' : 'contributors.commits',
            `+${formatted}${isOne ? ' commit' : ' commits'}`,
            { count: formatted }
        );
    }

    function formatRange(firstIso, latestIso, lang) {
        if (!firstIso || !latestIso) return '';
        const start = new Date(firstIso);
        const end = new Date(latestIso);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';

        try {
            const formatter = new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' });
            if (typeof formatter.formatRange === 'function') {
                return formatter.formatRange(start, end);
            }
            const startText = formatter.format(start);
            const endText = formatter.format(end);
            return startText === endText ? startText : `${startText} – ${endText}`;
        } catch {
            return '';
        }
    }

    function hashTint(name) {
        let hash = 0;
        for (let i = 0; i < name.length; i++) {
            hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
        }
        return hash % TINTS;
    }

    function createPlaceholder(name) {
        const span = document.createElement('span');
        span.className = `contributor-initial tint-${hashTint(name)}`;
        span.textContent = (name.trim().charAt(0) || '?').toUpperCase();
        return span;
    }

    function createAvatarNode(person) {
        const avatar = document.createElement('span');
        avatar.className = 'contributor-avatar';

        if (person.avatar) {
            const img = document.createElement('img');
            img.src = person.avatar;
            img.alt = '';
            img.loading = 'lazy';
            img.decoding = 'async';
            img.addEventListener('error', () => {
                img.remove();
                avatar.appendChild(createPlaceholder(person.name));
            });
            avatar.appendChild(img);
        } else {
            avatar.appendChild(createPlaceholder(person.name));
        }

        return avatar;
    }

    function buildCard() {
        const card = document.createElement('div');
        card.className = 'contribution-card';
        card.setAttribute('role', 'dialog');
        card.hidden = true;

        const arrow = document.createElement('span');
        arrow.className = 'contribution-arrow';
        arrow.setAttribute('aria-hidden', 'true');

        const head = document.createElement('div');
        head.className = 'contribution-head';

        const avatarBox = document.createElement('div');
        avatarBox.className = 'contribution-avatar';

        const title = document.createElement('div');
        title.className = 'contribution-title';

        const name = document.createElement('div');
        name.className = 'contribution-name';

        const range = document.createElement('div');
        range.className = 'contribution-range';

        title.append(name, range);

        const commits = document.createElement('a');
        commits.className = 'contribution-commits';
        commits.target = '_blank';
        commits.rel = 'noopener noreferrer';

        head.append(avatarBox, title, commits);

        const summary = document.createElement('ul');
        summary.className = 'contribution-summary';

        const profile = document.createElement('a');
        profile.className = 'contribution-profile';
        profile.target = '_blank';
        profile.rel = 'noopener noreferrer';

        const ghIcon = document.createElement('img');
        ghIcon.className = 'contribution-profile-icon';
        ghIcon.src = 'images/github.svg';
        ghIcon.alt = '';

        const profileText = document.createElement('span');
        profileText.className = 'contribution-profile-label';
        profileText.textContent = t('contributors.github-profile', 'GitHub profile');

        const chevron = document.createElement('span');
        chevron.className = 'material-symbols-rounded contribution-profile-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.textContent = 'chevron_right';

        profile.append(ghIcon, profileText, chevron);
        card.append(arrow, head, summary, profile);
        document.body.appendChild(card);

        state.card = card;
        state.arrow = arrow;
    }

    function fillCard(personEl, contribution) {
        const { card } = state;
        const login = personEl.getAttribute('data-login') || '';
        const lang = state.currentLang || getCurrentLang();

        const avatarClone = personEl.querySelector('.contributor-avatar').cloneNode(true);
        card.querySelector('.contribution-avatar').replaceChildren(avatarClone);

        card.querySelector('.contribution-name').textContent = login;
        card.setAttribute('aria-label', login);

        const rangeEl = card.querySelector('.contribution-range');
        const rangeText = formatRange(contribution.first, contribution.latest, lang);
        rangeEl.textContent = rangeText;
        rangeEl.hidden = !rangeText;

        const commitsEl = card.querySelector('.contribution-commits');
        commitsEl.textContent = formatCommits(contribution.commits, lang);
        commitsEl.setAttribute('href', commitsUrl(login, contribution));

        const summaryEl = card.querySelector('.contribution-summary');
        summaryEl.replaceChildren();
        contribution.summary.forEach(line => {
            const item = document.createElement('li');
            item.textContent = line;
            summaryEl.appendChild(item);
        });
        summaryEl.hidden = contribution.summary.length === 0;

        const href = safeUrl(personEl.getAttribute('href'));
        const profileEl = card.querySelector('.contribution-profile');
        if (href) profileEl.setAttribute('href', href);
        card.querySelector('.contribution-profile-label').textContent = t('contributors.github-profile', 'GitHub profile');
    }

    function placeCard(personEl) {
        const { card, arrow } = state;
        const picture = personEl.querySelector('.contributor-avatar').getBoundingClientRect();
        const target = personEl.getBoundingClientRect();
        const width = card.offsetWidth;
        const height = card.offsetHeight;
        const viewWidth = document.documentElement.clientWidth;
        const navbar = document.querySelector('.navbar');
        const topBound = navbar ? navbar.getBoundingClientRect().bottom + CARD_MARGIN : CARD_MARGIN;
        const bottomBound = window.innerHeight - CARD_MARGIN;

        const spaceBelow = bottomBound - target.bottom - CARD_GAP;
        const spaceAbove = picture.top - CARD_GAP - topBound;
        const below = spaceBelow >= height || spaceBelow >= spaceAbove;

        const center = picture.left + picture.width / 2;
        const left = Math.max(CARD_MARGIN, Math.min(viewWidth - CARD_MARGIN - width, center - width / 2));
        const cardTop = below ? target.bottom + CARD_GAP : picture.top - CARD_GAP - height;
        const arrowLeft = Math.max(ARROW_INSET, Math.min(width - ARROW_INSET, center - left));

        card.classList.toggle('above', !below);
        card.style.left = `${left + window.scrollX}px`;
        card.style.top = `${cardTop + window.scrollY}px`;
        arrow.style.left = `${arrowLeft}px`;
        card.style.transformOrigin = `${arrowLeft}px ${below ? '0' : '100%'}`;

        const overflow = below
            ? cardTop + height - bottomBound
            : topBound - cardTop;
        if (overflow > 0) {
            window.scrollBy({
                top: below ? overflow : -overflow,
                behavior: reduceMotion.matches ? 'auto' : 'smooth'
            });
        }
    }

    function openCard(personEl, contribution) {
        if (state.currentPerson) {
            state.currentPerson.classList.remove('selected');
        }
        state.currentPerson = personEl;
        personEl.classList.add('selected');
        state.grid.classList.add('focused');

        fillCard(personEl, contribution);
        state.card.hidden = false;
        placeCard(personEl);

        if (reduceMotion.matches || typeof state.card.animate !== 'function') return;
        state.card.animate([
            { opacity: 0, transform: 'scale(0.92)' },
            { opacity: 1, transform: 'none' }
        ], { duration: 200, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.05)' });
    }

    function closeCard(animate) {
        if (!state.currentPerson || !state.card) return;
        state.currentPerson.classList.remove('selected');
        state.currentPerson = null;
        state.grid.classList.remove('focused');

        if (!animate || reduceMotion.matches || typeof state.card.animate !== 'function') {
            state.card.hidden = true;
            return;
        }
        state.card.animate([
            { opacity: 1 },
            { opacity: 0, transform: 'scale(0.96)' }
        ], { duration: 120, easing: 'ease-in' }).onfinish = () => {
            if (!state.currentPerson) state.card.hidden = true;
        };
    }

    function updateCount() {
        const countEl = document.getElementById('contributors-count');
        const period = state.periods[state.activePeriodIndex];
        if (!countEl || !period) return;
        const lang = state.currentLang || getCurrentLang();
        try {
            countEl.textContent = new Intl.NumberFormat(lang).format(period.people.length);
        } catch {
            countEl.textContent = String(period.people.length);
        }
        countEl.hidden = false;
    }

    function measurePositions(peopleEls) {
        const origin = state.grid.getBoundingClientRect();
        const map = new Map();
        peopleEls.forEach(el => {
            if (el.style.display === 'none') return;
            const rect = el.getBoundingClientRect();
            map.set(el, { x: rect.left - origin.left, y: rect.top - origin.top });
        });
        return map;
    }

    function selectPeriod(index, tabsEl, peopleEls) {
        if (index === state.activePeriodIndex || index < 0 || index >= state.periods.length) return;
        closeCard(false);

        tabsEl.querySelectorAll('button').forEach((btn, i) => {
            const active = i === index;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', String(active));
        });
        window.kit?.placePill?.(tabsEl);

        const before = measurePositions(peopleEls);
        state.activePeriodIndex = index;

        peopleEls.forEach(el => {
            const place = el._periodPlaces[index];
            el.style.display = place < 0 ? 'none' : '';
            el.style.order = String(place);
        });

        updateCount();

        const after = measurePositions(peopleEls);
        const first = peopleEls.find(el => after.has(el));
        const rowGap = parseFloat(getComputedStyle(state.grid).rowGap) || 0;
        const maxShift = first ? MAX_SHIFT_ROWS * (first.offsetHeight + rowGap) : 0;

        after.forEach((to, el) => {
            const from = before.get(el);
            if (!from || reduceMotion.matches || typeof el.animate !== 'function') return;
            const dx = from.x - to.x;
            const dy = Math.max(-maxShift, Math.min(maxShift, from.y - to.y));
            if (dx === 0 && dy === 0) return;
            el.animate([
                { transform: `translate(${dx}px, ${dy}px)` },
                { transform: 'none' }
            ], { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.05)' });
        });
    }

    function render(data, translations) {
        const section = document.getElementById('contributors');
        const grid = document.getElementById('contributors-grid');
        const tabsEl = document.getElementById('contributors-period-tabs');
        const loadingEl = document.getElementById('contributors-state-loading');
        const emptyEl = document.getElementById('contributors-state-empty');
        if (!section || !grid) return;

        if (loadingEl) loadingEl.hidden = true;

        const periods = [];
        PERIODS.forEach(def => {
            const people = parsePeople(data[def.key]);
            if (people.length > 0) {
                periods.push({ key: def.key, labelKey: def.labelKey, fallback: def.fallback, people });
            }
        });

        if (periods.length === 0) {
            if (emptyEl) emptyEl.hidden = false;
            return;
        }

        state.periods = periods;
        state.activePeriodIndex = 0;
        state.rawDetails = (data && typeof data.contributor_details === 'object') ? data.contributor_details : null;
        state.summaryTranslations = translations || {};
        state.grid = grid;

        // Build unique contributor map preserving first appearance order
        const everyone = new Map();
        const placesByPeriod = periods.map(period => {
            const map = new Map();
            period.people.forEach((person, idx) => {
                if (!everyone.has(person.url)) everyone.set(person.url, person);
                if (!map.has(person.url)) map.set(person.url, idx);
            });
            return map;
        });

        const peopleEls = [];
        everyone.forEach(person => {
            const a = document.createElement('a');
            a.className = 'contributor';
            a.href = person.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.title = person.name;
            a.setAttribute('aria-label', person.name);
            a.setAttribute('data-login', person.name);

            const places = placesByPeriod.map(periodMap => periodMap.has(person.url) ? periodMap.get(person.url) : -1);
            a._periodPlaces = places;
            if (places[0] < 0) a.style.display = 'none';
            a.style.order = String(places[0]);

            a.appendChild(createAvatarNode(person));
            grid.appendChild(a);
            peopleEls.push(a);
        });

        if (tabsEl && periods.length > 1) {
            tabsEl.replaceChildren();
            periods.forEach((period, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = idx === 0 ? 'active' : '';
                btn.setAttribute('role', 'tab');
                btn.setAttribute('aria-selected', String(idx === 0));
                btn.textContent = t(period.labelKey, period.fallback);
                btn.addEventListener('click', () => selectPeriod(idx, tabsEl, peopleEls));
                tabsEl.appendChild(btn);
            });
            tabsEl.hidden = false;
            window.kit?.setupPillTabs?.(section);
        }

        updateCount();
        buildCard();

        // Capture click so tapping past the open card closes it instead of navigating another link
        document.addEventListener('click', event => {
            if (!state.card || state.card.contains(event.target)) return;

            const personEl = event.target instanceof Element ? event.target.closest('.contributor') : null;
            const activePeriod = state.periods[state.activePeriodIndex];
            const contribution = (personEl && state.grid.contains(personEl) && activePeriod)
                ? getContribution(activePeriod.key, personEl.getAttribute('data-login'))
                : null;

            if (contribution) {
                event.preventDefault();
                event.stopPropagation();
                if (personEl === state.currentPerson) closeCard(true);
                else openCard(personEl, contribution);
            } else if (state.currentPerson) {
                event.preventDefault();
                event.stopPropagation();
                closeCard(true);
            }
        }, true);

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && state.currentPerson) closeCard(true);
        });

        window.addEventListener('resize', () => closeCard(false));

        window.addEventListener('i18nLanguageChanged', event => {
            const newLang = event?.detail?.lang || getCurrentLang();
            state.currentLang = newLang;
            updateCount();
            if (tabsEl && periods.length > 1) {
                tabsEl.querySelectorAll('button').forEach((btn, idx) => {
                    const period = periods[idx];
                    if (period) btn.textContent = t(period.labelKey, period.fallback);
                });
                window.kit?.placePill?.(tabsEl);
            }
            fetchSummaryTranslations(newLang).then(nextTranslations => {
                if (state.currentLang !== newLang) return;
                state.summaryTranslations = nextTranslations;
                if (state.currentPerson) {
                    const activePeriod = state.periods[state.activePeriodIndex];
                    const contribution = activePeriod
                        ? getContribution(activePeriod.key, state.currentPerson.getAttribute('data-login'))
                        : null;
                    if (contribution) {
                        fillCard(state.currentPerson, contribution);
                        placeCard(state.currentPerson);
                    }
                }
            });
        });
    }

    function init() {
        if (!document.getElementById('contributors-grid')) return;

        state.currentLang = getCurrentLang();
        Promise.all([fetchJson('/people'), fetchSummaryTranslations(state.currentLang)])
            .then(([peopleData, translations]) => render(peopleData, translations))
            .catch(err => {
                console.error('Failed to load contributors', err);
                const loadingEl = document.getElementById('contributors-state-loading');
                const emptyEl = document.getElementById('contributors-state-empty');
                if (loadingEl) loadingEl.hidden = true;
                if (emptyEl) emptyEl.hidden = false;
            });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
