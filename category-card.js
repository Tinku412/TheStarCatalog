/* Witch Weekly - category page profile card (shared by all *-spell-casters pages).
   Keep scripts/build_seo.py (category_card_html) in sync with this markup: the build
   script prerenders the same card so search engines see it without running JS. */
(function (global) {
    'use strict';

    var COLUMNS = 'id, professional_name, personal_name, professional_identity, profile_picture_url, ' +
        'average_rating, review_count, upvotes, minimum_price, one_liner, slug, specialties, ' +
        'location, delivery_time, response_time, is_verified, works_online, experience, languages, ' +
        'provides_proof, refund_policy, provides_complimentary_recast, accepts_emergency';

    var ICON_STAR  = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,0.8 7.6,4.3 11.4,4.7 8.6,7.3 9.4,11.1 6,9.2 2.6,11.1 3.4,7.3 0.6,4.7 4.4,4.3" fill="currentColor"/></svg>';
    var ICON_UP    = '<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M6.6 4.6V2.8A1.1 1.1 0 0 0 5.5 1.7L3.8 5.6v5h4.7a1.1 1.1 0 0 0 1.1-.9l.6-3.7A1.1 1.1 0 0 0 9.1 4.6H6.6zM2.6 5.6H1.2v5h1.4v-5z" stroke="currentColor" stroke-width="1" stroke-linejoin="round" fill="none"/></svg>';
    var ICON_SAVE  = '<svg width="10" height="10" viewBox="0 0 12 14" fill="none"><path d="M1 1h10v12l-5-3.5L1 13V1z" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>';
    var ICON_CHECK = '<svg width="10" height="10" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 7.5l2.6 2.6L11 4.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var ICON_USER  = '<svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="7" cy="4.6" r="2.6" stroke="currentColor" stroke-width="1.4"/><path d="M1.8 12.4c.4-2.6 2.5-4 5.2-4s4.8 1.4 5.2 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function profileHref(p) {
        return p.slug ? ('/spellcasters/' + encodeURIComponent(p.slug)) : ('/profile.html?id=' + encodeURIComponent(p.id));
    }
    function yes(v) {
        if (v === true) return true;
        var s = String(v == null ? '' : v).trim().toLowerCase();
        return s === 'yes' || s === 'true';
    }
    function stars(avg) {
        var r = Math.floor((avg || 0) + 0.5), out = '';
        for (var i = 1; i <= 5; i++) out += '<span class="lsc-star' + (i <= r ? ' on' : '') + '">' + ICON_STAR + '</span>';
        return '<span class="lsc-stars" aria-hidden="true">' + out + '</span>';
    }

    function inner(p, noun, state) {
        state = state || {};
        var name   = p.professional_name || p.personal_name || 'spellcaster';
        var type   = p.professional_identity || '';
        var avg    = p.average_rating ? parseFloat(p.average_rating) : 0;
        var count  = p.review_count || 0;
        var alt    = type ? (name + ' \u2014 ' + type + ', ' + noun) : (name + ' \u2014 ' + noun);
        var title  = p.one_liner || ((type || 'Spellcaster') + ' \u2014 ' + noun);

        var rating;
        if (count > 0 && avg) rating = '<strong>' + avg.toFixed(1) + '</strong> <span class="lsc-c-count">(' + count + ' review' + (count === 1 ? '' : 's') + ')</span>';
        else if (count > 0)   rating = '<span class="lsc-c-count">' + count + ' review' + (count === 1 ? '' : 's') + '</span>';
        else                  rating = '<span class="lsc-c-count">No reviews yet</span>';

        var loc = p.location ? String(p.location).trim() : '';
        if (p.works_online === true) loc = loc ? (loc + ' \u00b7 Online') : 'Online';

        var pill = '';
        if (p.response_time) {
            var rt = String(p.response_time).trim();
            pill = /^within/i.test(rt) ? ('Replies ' + rt.charAt(0).toLowerCase() + rt.slice(1)) : ('Replies in ' + rt);
        }

        var bullets = [];
        var specs = String(p.specialties || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 3);
        if (specs.length)        bullets.push('Specialties: ' + specs.join(', '));
        if (p.delivery_time)     bullets.push('Delivery: ' + p.delivery_time);
        if (p.experience)        bullets.push('Experience: ' + p.experience);
        var perks = [];
        if (yes(p.provides_proof))                perks.push('Proof of work');
        if (yes(p.refund_policy))                 perks.push('Refund policy');
        if (yes(p.provides_complimentary_recast)) perks.push('Free recast');
        if (yes(p.accepts_emergency))             perks.push('Emergency requests');
        if (perks.length)        bullets.push('Offers: ' + perks.join(', '));
        else if (p.languages)    bullets.push('Languages: ' + p.languages);
        bullets = bullets.slice(0, 4);

        var price = '';
        var rawPrice = p.minimum_price ? String(p.minimum_price).trim() : '';
        if (rawPrice) {
            var label = 'From', val = rawPrice.replace(/^from\s*/i, '');
            if (val.charAt(0) === '<') { label = 'Under'; val = val.slice(1).trim(); }
            price = '<div class="lsc-c-price">' + label + ' <strong>' + esc(val) + '</strong></div>';
        }

        return '' +
            '<div class="card-image-wrap">' +
                '<img class="featured-card-img" src="' + esc(p.profile_picture_url || '/svgviewer-png-output.png') + '" alt="' + esc(alt) + '" loading="lazy" width="300" height="225">' +
                ((p.is_verified === true || type) ? '<div class="lsc-c-badges">' +
                    (p.is_verified === true ? '<span class="lsc-c-badge verified">' + ICON_CHECK + 'Verified</span>' : '') +
                    (type ? '<span class="lsc-c-badge">' + esc(type) + '</span>' : '') +
                '</div>' : '') +
            '</div>' +
            '<div class="featured-card-body">' +
                '<div class="lsc-c-rating">' +
                    '<div class="lsc-c-rate">' + stars(avg) + '<span class="lsc-c-rate-text">' + rating + '</span></div>' +
                    '<div class="card-actions">' +
                        '<button class="action-btn upvote-btn' + (state.upvoted ? ' active' : '') + '" title="Recommend" aria-label="Recommend ' + esc(name) + '">' + ICON_UP + '</button>' +
                        '<button class="action-btn bookmark-btn' + (state.saved ? ' active' : '') + '" title="Save" aria-label="Save ' + esc(name) + '">' + ICON_SAVE + '</button>' +
                    '</div>' +
                '</div>' +
                '<h3 class="lsc-c-title">' + esc(title) + '</h3>' +
                '<div class="featured-card-name lsc-c-by">' + ICON_USER + '<a class="lsc-card-link" href="' + esc(profileHref(p)) + '">' + esc(name) + '</a></div>' +
                (loc ? '<div class="lsc-c-loc">' + esc(loc) + '</div>' : '') +
                (pill ? '<div class="lsc-c-pill">' + esc(pill) + '</div>' : '') +
                (bullets.length ? '<ul class="lsc-c-list">' + bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' : '') +
                price +
            '</div>';
    }

    global.scCategoryCard = { COLUMNS: COLUMNS, inner: inner };
})(window);
