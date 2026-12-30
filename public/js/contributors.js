// Contributors on the donate page, each with a card of what they worked on
(function () {
    'use strict';

    const API_URL = 'https://api.morphe.software/v2';
    const GITHUB_ORG = 'MorpheApp';
    // The API names these two locales with a region, unlike the site
    const SUMMARY_LOCALES = { ar: 'ar-SA', az: 'az-AZ' };
    const CARD_GAP = 12;

    const section = document.getElementById('contributors');
    if (!section) return;

    const grid = document.getElementById('contributors-avatars');
    const tabs = document.getElementById('contributors-periods');
    const card = document.getElementById('contribution-card');

    let data = null;
    let summaries = {};
    let lang = document.documentElement.lang;
    let period = 'contributors';
    let expanded = false;
    let openLink = null;
    let pressedLink = null;

    function getJson(path) {
        return fetch(API_URL + path).then(response => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
        });
    }

    function formatNumber(number) {
        return new Intl.NumberFormat(lang).format(number);
    }

    function createAvatar(person) {
        const link = document.createElement('a');
        link.className = 'donate-avatar';
        link.href = person.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = person.name;
        link.dataset.login = person.name;
        if (getContribution(person.name)) {
            link.setAttribute('aria-haspopup', 'dialog');
            link.setAttribute('aria-expanded', 'false');
        }

        const img = document.createElement('img');
        // The API links to 256px avatars, far more than a 44px circle needs
        img.src = person.avatar.replace('s=256', 's=96');
        img.alt = person.name;
        img.loading = 'lazy';
        img.addEventListener('error', () => {
            link.textContent = person.name[0].toUpperCase();
        });
        link.appendChild(img);
        return link;
    }

    function renderGrid() {
        const people = data[period];
        // Same limits as the backers above
        const limit = window.matchMedia('(max-width: 600px)').matches ? 35 : 119;
        const shown = expanded ? people : people.slice(0, limit);
        grid.replaceChildren(...shown.map(createAvatar));

        if (shown.length < people.length) {
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'donate-avatar donate-avatar-more';
            more.textContent = `+${formatNumber(people.length - shown.length)}`;
            more.title = window.i18n?.translate('donate.backers-all') || 'See all';
            more.addEventListener('click', () => {
                expanded = true;
                renderGrid();
                // The button is gone, so keyboard focus moves on to the first avatar it revealed
                grid.children[limit].focus({ preventScroll: true });
            });
            grid.appendChild(more);
        }

        document.getElementById('contributors-count').textContent = formatNumber(people.length);
    }

    // Avatars glide from their old places to the new ones, and those who were not shown fade in
    function renderGridAnimated() {
        const before = new Map(Array.from(grid.children, el => [el.dataset.login, el.getBoundingClientRect()]));
        renderGrid();
        if (window.kit.reduceMotion.matches) return;

        // Measured all at once, since reading a position after starting an animation is slow
        const moves = Array.from(grid.children, el => [el, before.get(el.dataset.login), el.getBoundingClientRect()]);
        moves.forEach(([el, from, to]) => {
            const start = from
                ? { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }
                : { opacity: 0, transform: 'scale(0.6)' };
            el.animate([start, {}], { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.05)' });
        });
    }

    function getContribution(login) {
        return data.contributor_details?.[period]?.[login];
    }

    function commitsUrl(login, contribution) {
        // One day early, since GitHub dates commits in the author's timezone
        const since = new Date(contribution.first);
        since.setUTCDate(since.getUTCDate() - 1);
        const query = [
            `author:${login}`,
            `author-date:>=${since.toISOString().slice(0, 10)}`,
            ...contribution.repos.map(repo => `repo:${GITHUB_ORG}/${repo}`)
        ];
        return `https://github.com/search?q=${encodeURIComponent(query.join(' '))}&type=commits&s=author-date&o=desc`;
    }

    function formatRange(first, latest) {
        return new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' })
            .formatRange(new Date(first), new Date(latest));
    }

    function fillCard() {
        const login = openLink.dataset.login;
        const contribution = getContribution(login);
        const lines = summaries[period]?.[login] || contribution.summary || [];

        card.querySelector('.donate-avatar').replaceChildren(openLink.firstChild.cloneNode(true));
        document.getElementById('contribution-name').textContent = login;
        card.querySelector('.contribution-range').textContent = formatRange(contribution.first, contribution.latest);
        card.querySelector('.contribution-summary').replaceChildren(...lines.map(line => {
            const item = document.createElement('li');
            // A line without a translation is English, also on a right to left page
            item.dir = 'auto';
            item.textContent = line;
            return item;
        }));
        document.getElementById('contribution-commits-count').textContent = formatNumber(contribution.commits);
        document.getElementById('contribution-commits').href = commitsUrl(login, contribution);
        document.getElementById('contribution-profile').href = openLink.href;
    }

    // Phones ignore this position and dock the card to the bottom of the screen
    function placeCard() {
        const avatar = openLink.getBoundingClientRect();
        const bounds = grid.getBoundingClientRect();
        const width = card.offsetWidth;
        const height = card.offsetHeight;
        const maxTop = window.innerHeight - CARD_GAP - height;
        const below = avatar.bottom + CARD_GAP;
        const above = avatar.top - CARD_GAP - height;

        let left = avatar.left + (avatar.width - width) / 2;
        let top = below <= maxTop ? below : above;
        if (top < CARD_GAP) {
            // Too tall for either, so it goes beside the avatar and stays whole on the screen
            const right = avatar.right + CARD_GAP;
            left = right + width <= bounds.right ? right : avatar.left - CARD_GAP - width;
            top = Math.max(CARD_GAP, Math.min(avatar.top, maxTop));
        }
        left = Math.max(bounds.left, Math.min(bounds.right - width, left));

        card.style.setProperty('--card-left', `${left + window.scrollX}px`);
        card.style.setProperty('--card-top', `${top + window.scrollY}px`);
    }

    function loadSummaries() {
        const requested = lang;
        summaries = {};
        if (requested === 'en') return;
        getJson(`/people-summaries/${SUMMARY_LOCALES[requested] || requested}.json`)
            .then(json => {
                if (requested !== lang) return;
                summaries = json;
                if (openLink) {
                    fillCard();
                    placeCard();
                }
            })
            .catch(error => console.warn('Contributor summaries stay in English', error));
    }

    // A direct link cannot scroll to a hidden section, and the backers above may still load and
    // push it away, so it is kept in view until the visitor does something
    function holdInView() {
        // The reveal animation moves the section, which would throw off the scroll
        section.classList.remove('will-reveal');
        const observer = new ResizeObserver(() => section.scrollIntoView({ behavior: 'instant' }));
        observer.observe(document.body);
        ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(name => {
            window.addEventListener(name, () => observer.disconnect(), { once: true, passive: true });
        });
    }

    // The browser closes the card on an outside press before the click arrives,
    // so a second click on the same avatar would open it again
    grid.addEventListener('pointerdown', () => { pressedLink = openLink; });

    grid.addEventListener('click', event => {
        const link = event.target.closest('a[aria-haspopup]');
        const wasOpen = link === pressedLink;
        pressedLink = null;
        // Without popover support, or with a new tab key held, it stays a link to the profile
        if (!link || !card.showPopover || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        if (wasOpen) return;

        openLink = link;
        fillCard();
        card.showPopover();
        placeCard();
        // Only once it is in place, or the browser scrolls the page to where the card was before
        card.focus({ preventScroll: true });
        link.setAttribute('aria-expanded', 'true');
    });

    card.addEventListener('beforetoggle', event => {
        if (event.newState !== 'closed' || !openLink) return;
        openLink.setAttribute('aria-expanded', 'false');
        openLink = null;
    });

    window.addEventListener('resize', () => { if (openLink) placeCard(); });

    tabs.addEventListener('click', event => {
        const tab = event.target.closest('button');
        if (!tab) return;
        period = tab.dataset.period;
        tabs.querySelectorAll('button').forEach(button => {
            button.classList.toggle('active', button === tab);
            button.setAttribute('aria-pressed', String(button === tab));
        });
        window.kit.placePill(tabs);
        renderGridAnimated();
    });

    ['i18nReady', 'i18nLanguageChanged'].forEach(name => window.addEventListener(name, event => {
        lang = event.detail.lang;
        loadSummaries();
        if (data) renderGrid();
    }));

    getJson('/people')
        .then(json => {
            if (!json.contributors?.length) return;
            data = json;
            renderGrid();
            if (window.location.hash === '#contributors') holdInView();
            section.hidden = false;
            window.kit.setupPillTabs(section);
        })
        .catch(error => console.error('Failed to load contributors', error));
})();
