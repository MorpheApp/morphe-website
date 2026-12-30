// Open Collective backers & sponsors loader
(function () {
    'use strict';

    var OC_SLUG = 'morpheapp';
    var OC_GQL  = 'https://api.opencollective.com/graphql/v2';

    // API page size. Results are paged so older backers are never cut off
    var PAGE_SIZE = 1000;

    // Anyone with an Open Collective profile who gave at least this much in the recent window
    // also counts as a Mega Supporter. Guest checkouts have no profile page to link to
    var MEGA_RECENT_AMOUNT = 50;
    var MEGA_RECENT_DAYS   = 30;

    // The last loaded list, shown at once on the next visit while a new one loads
    var CACHE_KEY = 'donate-backers';
    // A few rows are enough; the rest sit behind the "+N" link to Open Collective
    var MAX_AVATARS = 119;
    var MAX_AVATARS_PHONE = 35;

    function membersQuery(offset) {
        return [
            '{ collective(slug: "' + OC_SLUG + '") {',
            '  members(role: BACKER, limit: ' + PAGE_SIZE + ', offset: ' + offset + ', orderBy: { field: CREATED_AT, direction: DESC }) {',
            '    totalCount nodes { createdAt totalDonations { value } tier { name } account { name imageUrl(height: 128) slug website } }',
            '  }',
            '}}'
        ].join(' ');
    }

    function recentContributionsQuery(offset, dateFrom) {
        return [
            '{ transactions(account: { slug: "' + OC_SLUG + '" }, type: CREDIT, kind: [CONTRIBUTION],',
            '  dateFrom: "' + dateFrom + '", limit: ' + PAGE_SIZE + ', offset: ' + offset + ') {',
            '  totalCount nodes { amount { value } fromAccount { slug isIncognito ... on Individual { isGuest } } }',
            '}}'
        ].join(' ');
    }

    function gql(query) {
        return fetch(OC_GQL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: query })
        }).then(function (r) {
            if (!r.ok) throw new Error('GraphQL error');
            return r.json();
        }).then(function (data) {
            if (data.errors && data.errors.length) throw new Error(data.errors[0].message);
            return data.data;
        });
    }

    // Fetches every page. pick() returns the { totalCount, nodes } collection from a response
    function fetchAll(buildQuery, pick) {
        var all = [];
        function next(offset) {
            return gql(buildQuery(offset)).then(function (data) {
                var page = pick(data);
                if (!page) throw new Error('Missing collection in response');
                var nodes = page.nodes || [];
                all = all.concat(nodes);
                if (nodes.length > 0 && all.length < page.totalCount) {
                    return next(offset + nodes.length);
                }
                return { totalCount: page.totalCount, nodes: all };
            });
        }
        return next(0);
    }

    // Total contributed per account slug within the recent window
    function fetchRecentTotals() {
        var dateFrom = new Date(Date.now() - MEGA_RECENT_DAYS * 24 * 60 * 60 * 1000).toISOString();
        return fetchAll(
            function (offset) { return recentContributionsQuery(offset, dateFrom); },
            function (data) { return data && data.transactions; }
        ).then(function (result) {
            var totals = {};
            result.nodes.forEach(function (tx) {
                var from = tx && tx.fromAccount;
                if (!from || !from.slug || from.isGuest || from.isIncognito) return;
                var slug = from.slug;
                totals[slug] = (totals[slug] || 0) + ((tx.amount && tx.amount.value) || 0);
            });
            return totals;
        });
    }

    function avatarLimit() {
        return window.matchMedia('(max-width: 600px)').matches ? MAX_AVATARS_PHONE : MAX_AVATARS;
    }

    // Placeholders in the place of the cards and avatars, so the page does not jump when they load
    function showSkeleton() {
        [
            ['donate-spotlight', 'spotlight-skeleton', 3],
            ['donate-avatars', 'donate-avatar', avatarLimit() + 1]
        ].forEach(function (item) {
            var box = document.getElementById(item[0]);
            if (!box) return;
            box.classList.add('donate-loading');
            for (var i = 0; i < item[2]; i++) {
                var placeholder = document.createElement('span');
                placeholder.className = item[1] + ' donate-skeleton';
                box.appendChild(placeholder);
            }
        });
    }

    function hideSkeleton() {
        document.querySelectorAll('.donate-skeleton').forEach(function (el) { el.remove(); });
        document.querySelectorAll('.donate-loading').forEach(function (el) { el.classList.remove('donate-loading'); });
        var stateLoad = document.getElementById('donate-state-loading');
        if (stateLoad) stateLoad.hidden = true;
    }

    function showEmpty() {
        var spotlight  = document.getElementById('donate-spotlight');
        var stateEmpty = document.getElementById('donate-state-empty');
        hideSkeleton();
        if (spotlight)  spotlight.hidden  = true;
        if (stateEmpty) stateEmpty.hidden = false;
    }

    function isMegaTier(node) {
        if (!node || !node.tier || !node.tier.name) return false;
        var name = node.tier.name.toLowerCase();
        return name.indexOf('mega') !== -1 ||
               name.indexOf('sponsor') !== -1;
    }

    // Turns the API data into what the page shows, small enough to be cached
    function collectBackers(nodes, totalCount, recentTotals) {
        // Aggregate backers by account slug to avoid duplicates
        var uniqueBackers = {};
        var validNodesCount = 0;

        nodes.forEach(function(node) {
            if (!node || !node.account) return;
            validNodesCount++;

            var account = node.account;
            var slug = account.slug || account.id || ('anon-' + Math.random().toString(36).substring(2, 9));
            if (!uniqueBackers[slug]) {
                uniqueBackers[slug] = {
                    account: account,
                    totalDonations: { value: 0 },
                    createdAt: node.createdAt,
                    isMega: (recentTotals[slug] || 0) >= MEGA_RECENT_AMOUNT
                };
            }
            uniqueBackers[slug].totalDonations.value += (node.totalDonations && node.totalDonations.value) || 0;
            if (isMegaTier(node)) {
                uniqueBackers[slug].isMega = true;
            }
            if (node.createdAt && new Date(node.createdAt) < new Date(uniqueBackers[slug].createdAt)) {
                uniqueBackers[slug].createdAt = node.createdAt;
            }
        });

        var aggregatedNodes = Object.keys(uniqueBackers).map(function(slug) {
            return uniqueBackers[slug];
        });

        // Separate Mega Supporters and others
        var megaSupporters = aggregatedNodes.filter(function(n) { return n.isMega; });
        var otherBackers = aggregatedNodes.filter(function(n) { return !n.isMega; });

        // Sort Mega Supporters by total donations (most ever)
        megaSupporters.sort(function (a, b) {
            return b.totalDonations.value - a.totalDonations.value;
        });

        // Sort all other backers strictly by total donations
        otherBackers.sort(function (a, b) {
            var difference = b.totalDonations.value - a.totalDonations.value;
            if (difference !== 0) return difference;

            // Secondary sort: Longest donating (Oldest first)
            var dateA = new Date(a.createdAt || 0);
            var dateB = new Date(b.createdAt || 0);
            return dateA - dateB;
        });

        function compact(backer) {
            var account = backer.account;
            return {
                account: { name: account.name, imageUrl: account.imageUrl, slug: account.slug, website: account.website },
                createdAt: backer.createdAt
            };
        }

        return {
            total: totalCount,
            mega: megaSupporters.map(compact),
            others: otherBackers.slice(0, MAX_AVATARS).map(compact),
            // Everyone outside the mega cards, including those without a public account
            othersTotal: Math.max(0, totalCount - validNodesCount) + otherBackers.length
        };
    }

    function renderBackers(backers) {
        var container = document.getElementById('donate-avatars');
        if (!container) return;
        hideSkeleton();
        container.querySelectorAll('.donate-avatar').forEach(function (el) { el.remove(); });

        if (backers.mega.length === 0 && backers.others.length === 0) {
            showEmpty();
            return;
        }

        var countEl = document.getElementById('donate-backers-count');
        if (countEl && backers.total) {
            countEl.textContent = backers.total.toLocaleString();
            countEl.hidden = false;
        }

        renderSpotlight(backers.mega);
        var shown = backers.others.slice(0, avatarLimit());

        shown.forEach(function (node) {
            var account = node.account;
            var displayName = (account.name && account.name.trim()) || 'Backer';

            var a = document.createElement('a');
            a.href      = 'https://opencollective.com/' + (account.slug || '');
            a.target    = '_blank';
            a.rel       = 'noopener noreferrer';
            a.className = 'donate-avatar';
            a.title     = 'Backer: ' + displayName;

            if (account.imageUrl && hasOwnAvatar(account.imageUrl)) {
                var img     = document.createElement('img');
                img.src     = account.imageUrl;
                img.alt     = displayName;
                img.loading = 'lazy';
                img.onerror = function () {
                    this.remove();
                    var initials = document.createElement('span');
                    initials.textContent = displayName[0].toUpperCase();
                    a.appendChild(initials);
                };
                a.appendChild(img);
            } else {
                fillPlaceholder(a, displayName, account.slug);
            }

            container.appendChild(a);
        });

        var remaining = backers.othersTotal - shown.length;
        if (remaining > 0) {
            var more = document.createElement('a');
            more.href       = 'https://opencollective.com/morpheapp#section-contributors';
            more.target     = '_blank';
            more.rel        = 'noopener noreferrer';
            more.className  = 'donate-avatar donate-avatar-more';
            more.textContent = '+' + remaining;
            more.title      = remaining + ' more backers';
            container.appendChild(more);
        }
    }

    // Uploaded avatars carry a hash segment (/slug/227f30c/avatar/...); generated ones do not
    function hasOwnAvatar(url) {
        return /\/[0-9a-f]{6,}\/avatar\//i.test(url);
    }

    function symbol(name) {
        var icon = document.createElement('span');
        icon.className = 'material-symbols-rounded';
        icon.textContent = name;
        return icon;
    }

    var ANONYMOUS = /^(guest|incognito|anonymous|backer|)$/i;
    var TINTS = 6;

    // Generated avatars become a soft brand tint with an initial, or a heart for anonymous backers
    function fillPlaceholder(el, name, seed) {
        var clean = (name || '').trim();
        // Seed by account so many "Guest" backers do not all share one colour
        var key = seed || clean;
        var hash = 0;
        for (var i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
        el.classList.add('donate-avatar-placeholder', 'tint-' + (hash % TINTS));
        if (ANONYMOUS.test(clean)) {
            el.appendChild(symbol('favorite'));
        } else {
            var initial = document.createElement('span');
            initial.textContent = clean[0].toUpperCase();
            el.appendChild(initial);
        }
    }

    // Top supporters sit above the grid with their own card
    function renderSpotlight(nodes) {
        var box = document.getElementById('donate-spotlight');
        if (!box) return;
        box.replaceChildren();
        box.hidden = !nodes.length;
        var lang = (window.i18n && window.i18n.getCurrentLanguage && window.i18n.getCurrentLanguage()) || document.documentElement.lang || 'en';
        var label = (window.i18n && window.i18n.translate && window.i18n.translate('donate.tier3-name')) || 'Mega Supporter';
        if (label === 'donate.tier3-name') label = 'Mega Supporter';

        nodes.forEach(function (node) {
            var account = node.account;
            var name = (account.name && account.name.trim()) || 'Backer';
            var card = document.createElement('a');
            card.className = 'donate-spotlight-card';
            card.href = account.website || ('https://opencollective.com/' + (account.slug || ''));
            card.target = '_blank';
            card.rel = 'noopener noreferrer';
            card.setAttribute('data-umami-event', 'Mega Supporter Click');

            var ring = document.createElement('span');
            ring.className = 'spotlight-ring';
            var face = document.createElement('span');
            face.className = 'spotlight-face';
            if (account.imageUrl && hasOwnAvatar(account.imageUrl)) {
                var img = document.createElement('img');
                img.src = account.imageUrl;
                img.alt = '';
                img.onerror = function () { this.remove(); face.textContent = name[0].toUpperCase(); };
                face.appendChild(img);
            } else if (ANONYMOUS.test(name)) {
                face.appendChild(symbol('favorite'));
            } else {
                face.textContent = name[0].toUpperCase();
            }
            ring.appendChild(face);

            var info = document.createElement('span');
            info.className = 'spotlight-info';

            var badge = document.createElement('span');
            badge.className = 'spotlight-badge';
            badge.appendChild(symbol('emoji_events'));
            var badgeText = document.createElement('span');
            badgeText.setAttribute('data-i18n', 'donate.tier3-name');
            badgeText.textContent = label;
            badge.appendChild(badgeText);

            var title = document.createElement('span');
            title.className = 'spotlight-name';
            title.textContent = name;

            info.appendChild(badge);
            info.appendChild(title);

            if (node.createdAt) {
                var since = document.createElement('span');
                since.className = 'spotlight-since';
                var date = new Date(node.createdAt);
                var text = isNaN(date) ? '' : new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' }).format(date);
                if (text) {
                    since.appendChild(symbol('favorite'));
                    since.appendChild(document.createTextNode(text));
                    info.appendChild(since);
                }
            }

            var go = symbol('open_in_new');
            go.classList.add('spotlight-go');

            card.appendChild(ring);
            card.appendChild(info);
            card.appendChild(go);
            box.appendChild(card);
        });
    }

    function readCache() {
        try {
            return localStorage.getItem(CACHE_KEY);
        } catch (e) {
            return null;
        }
    }

    function writeCache(json) {
        try {
            localStorage.setItem(CACHE_KEY, json);
        } catch (e) {
            // Storage can be full or blocked, the list then loads every time
        }
    }

    var cached = readCache();
    if (cached) {
        try {
            renderBackers(JSON.parse(cached));
        } catch (e) {
            cached = null;
        }
    }
    if (!cached) showSkeleton();

    var membersRequest = fetchAll(
        membersQuery,
        function (data) { return data && data.collective && data.collective.members; }
    );

    // Recent totals only add badges, so a failure here should not hide the backer list
    var recentRequest = fetchRecentTotals().catch(function (err) {
        console.error('Failed to load recent contributions', err);
        return null;
    });

    Promise.all([membersRequest, recentRequest])
        .then(function (results) {
            var recentTotals = results[1];
            // Without the recent totals some mega supporters would be missing, so a full cached list is better
            if (!recentTotals && cached) return;

            var backers = collectBackers(results[0].nodes, results[0].totalCount, recentTotals || {});
            var json = JSON.stringify(backers);
            if (json !== cached) renderBackers(backers);
            if (recentTotals && backers.total) writeCache(json);
        })
        .catch(function (err) {
            console.error('Failed to load backers', err);
            if (cached) return;
            // Open Collective limits requests, so this is common. The "See all" link still leads to the list
            hideSkeleton();
            ['donate-spotlight', 'donate-avatars'].forEach(function (id) {
                var box = document.getElementById(id);
                if (box) box.hidden = true;
            });
        });
})();
