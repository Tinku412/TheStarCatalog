window.scIsAdminSession = async function (client) {
    var email = '';
    try {
        if (window.scAuth && scAuth.currentUser && scAuth.currentUser.email) {
            email = scAuth.currentUser.email;
        } else if (client && client.auth && client.auth.getSession) {
            var res = await client.auth.getSession();
            var user = res && res.data && res.data.session && res.data.session.user;
            email = (user && user.email) || '';
        }
    } catch (e) {}
    return String(email).toLowerCase() === 'rkbprashanth123@gmail.com';
};

window.scTrack = function (client, row) {
    if (!client || !row) return;
    window.scIsAdminSession(client).then(function (skip) {
        if (skip) return;
        try { client.from('sc_analytics').insert(row).then(function () {}); } catch (e) {}
    });
};

window.scOpenImage = function (url) {
    if (!url) return;
    var overlay = document.getElementById('scImageModal');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'scImageModal';
        overlay.className = 'sc-image-modal';
        overlay.hidden = true;
        overlay.innerHTML = '<button type="button" class="sc-image-modal-close" aria-label="Close">×</button><img alt="Attached image">';
        document.body.appendChild(overlay);
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay || (e.target.closest && e.target.closest('.sc-image-modal-close'))) overlay.hidden = true;
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') overlay.hidden = true;
        });
    }
    overlay.querySelector('img').src = url;
    overlay.hidden = false;
};

document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-sc-image]');
    if (!el) return;
    e.preventDefault();
    window.scOpenImage(el.getAttribute('data-sc-image'));
});

window.scBindImagePicker = function (input, previewEl, max) {
    var files = [];
    var limit = max || 2;
    function sync() {
        if (!input || typeof DataTransfer === 'undefined') return;
        var dt = new DataTransfer();
        files.forEach(function (file) { dt.items.add(file); });
        input.files = dt.files;
    }
    function render() {
        if (!previewEl) return;
        previewEl.innerHTML = '';
        files.forEach(function (file, index) {
            var item = document.createElement('div');
            item.className = 'image-preview-item';
            var img = document.createElement('img');
            img.alt = '';
            var reader = new FileReader();
            reader.onload = function (ev) { img.src = ev.target.result; };
            reader.readAsDataURL(file);
            var remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'image-preview-remove';
            remove.setAttribute('aria-label', 'Remove image');
            remove.textContent = '×';
            remove.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                files.splice(index, 1);
                sync();
                render();
            });
            item.appendChild(img);
            item.appendChild(remove);
            previewEl.appendChild(item);
        });
    }
    if (input) {
        input.addEventListener('change', function () {
            Array.from(input.files || []).forEach(function (file) {
                if (files.length < limit) files.push(file);
            });
            sync();
            render();
        });
    }
    return {
        reset: function () {
            files = [];
            if (input) input.value = '';
            sync();
            render();
        }
    };
};

window.scBusy = function (on, label) {
    var el = document.getElementById('scBusy');
    if (!el) {
        el = document.createElement('div');
        el.id = 'scBusy';
        el.className = 'sc-busy';
        el.hidden = true;
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.innerHTML = '<div class="sc-busy-spinner" aria-hidden="true"></div><span class="sc-busy-label">Processing</span>';
        document.body.appendChild(el);
    }
    var text = el.querySelector('.sc-busy-label');
    if (text) text.textContent = label || 'Processing';
    el.hidden = !on;
};

/**
 * Shared site footer — keep specialty URLs in sync across the site.
 * Dedicated specialty pages (use these instead of ?specialty= query links):
 *   love-spell-casters.html, money-spell-casters.html, protection-spell-casters.html,
 *   hex-and-curse-removal.html, cord-cutting-spellcasters.html, banishment-spell-casters.html,
 *   reconciliation-spell-casters.html, court-case-spell-casters.html, fertility-spell-casters.html,
 *   road-opener-spell-casters.html, obsession-spell-casters.html, revenge-spell-casters.html,
 *   beauty-spell-casters.html
 */

/* Scrolling ticker below site header */
// (function () {
//     if (document.getElementById('siteTicker') || document.body.dataset.noTicker === 'true') return;

//     const header = document.querySelector('header.site-header');
//     if (!header) return;

//     const items = [
//         'Community-reviewed spellcasters — real reviews from real clients',
//         'New practitioners added regularly — browse the directory',
//         'Know a legit spellcaster? Submit them to help the community',
//         'Read verified reviews before you hire — protect yourself from scams',
//         'Love • Money • Protection • Reconciliation & more specialties live',
//         'Sign in with Google to save profiles, recommend & write reviews',
//         'Every review is tied to a verified Google account',
//         'No paid rankings — community trust only',
//     ];

//     function buildItemsHtml() {
//         return items.map(function (text) {
//             return '<span class="site-ticker-item">' + text + '</span><span class="site-ticker-sep" aria-hidden="true">✦</span>';
//         }).join('');
//     }

//     const ticker = document.createElement('div');
//     ticker.id = 'siteTicker';
//     ticker.className = 'site-ticker';
//     ticker.setAttribute('aria-label', 'Site updates');
//     ticker.innerHTML =
//         '<div class="site-ticker-viewport">' +
//             '<div class="site-ticker-track">' +
//                 '<div class="site-ticker-group">' + buildItemsHtml() + '</div>' +
//                 '<div class="site-ticker-group" aria-hidden="true">' + buildItemsHtml() + '</div>' +
//             '</div>' +
//         '</div>';

//     header.insertAdjacentElement('afterend', ticker);
// })();

(function () {
    const el = document.getElementById('siteFooter');
    if (!el) return;

    el.innerHTML = `
        <div class="footer-top">
            <div class="footer-col">
                <div class="footer-col-title">Witch Weekly</div>
                <div style="display:flex;align-items:center;gap:9px;margin-bottom:10px;">
                    <div class="monogram" style="border-color:#2c3f52;width:32px;height:32px;">
                        <svg width="20" height="20" viewBox="0 0 26 26" fill="none" aria-hidden="true">
                            <polygon points="13,2 15,10 23,8 17,14 23,20 15,18 13,26 11,18 3,20 9,14 3,8 11,10" stroke="#c9b97a" stroke-width="1" fill="none"/>
                        </svg>
                    </div>
                    <span style="font-family:'Source Code Pro', monospace;font-size:12px;color:var(--cream);letter-spacing:0.1em;">WitchWeekly</span>
                </div>
                <p class="footer-logo-desc">A community-run directory of spell casters and spiritual practitioners. Real reviews from real people, built to protect seekers from fraud.</p>
                <div class="footer-social">
                    <a href="https://www.instagram.com/witchweeklyreviews" target="_blank" rel="noopener" aria-label="Instagram" class="footer-social-link">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <rect x="2" y="2" width="20" height="20" rx="5" ry="5" stroke="currentColor" stroke-width="1.5" fill="none"/>
                            <circle cx="12" cy="12" r="4.5" stroke="currentColor" stroke-width="1.5" fill="none"/>
                            <circle cx="17.5" cy="6.5" r="1" fill="currentColor"/>
                        </svg>
                    </a>
                    <a href="https://www.reddit.com/r/WitchWeekly/" target="_blank" rel="noopener" aria-label="Reddit" class="footer-social-link">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5" fill="none"/>
                            <circle cx="8.5" cy="13" r="1.2" fill="currentColor"/>
                            <circle cx="15.5" cy="13" r="1.2" fill="currentColor"/>
                            <path d="M8.5 16.5c1 1 5.5 1 7 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" fill="none"/>
                            <circle cx="18.5" cy="8" r="1.5" stroke="currentColor" stroke-width="1.3" fill="none"/>
                            <path d="M15 6.5c1-2 4.5-1 4 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" fill="none"/>
                            <path d="M5.5 8.5C6.5 6 11 5.5 12 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" fill="none"/>
                        </svg>
                    </a>
                    <a href="https://www.facebook.com/" target="_blank" rel="noopener" aria-label="Facebook" class="footer-social-link">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <rect x="2" y="2" width="20" height="20" rx="4" stroke="currentColor" stroke-width="1.5" fill="none"/>
                            <path d="M15 8h-2a1 1 0 0 0-1 1v2h3l-.5 3H12v6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                        </svg>
                    </a>
                    <a href="https://www.linkedin.com/" target="_blank" rel="noopener" aria-label="LinkedIn" class="footer-social-link">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <rect x="2" y="2" width="20" height="20" rx="3" stroke="currentColor" stroke-width="1.5" fill="none"/>
                            <path d="M7 10v7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                            <circle cx="7" cy="7.5" r="1" fill="currentColor"/>
                            <path d="M11 17v-4a2 2 0 0 1 4 0v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                            <path d="M11 10v7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                        </svg>
                    </a>
                    <a href="https://x.com/" target="_blank" rel="noopener" aria-label="X / Twitter" class="footer-social-link">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <path d="M4 4l16 16M20 4 4 20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                        </svg>
                    </a>
                    <a href="https://www.tumblr.com/" target="_blank" rel="noopener" aria-label="Tumblr" class="footer-social-link">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <path d="M10 4v11a3 3 0 0 0 3 3h2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                            <path d="M7 9h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                        </svg>
                    </a>
                </div>
            </div>
            <div class="footer-col">
                <div class="footer-col-title">Quick Links</div>
                <ul class="footer-links">
                    <li><a href="/index.html">Home</a></li>
                    <li><a href="/index.html">Browse Spell Casters</a></li>
                    <li><a href="/find-spellcaster.html">Find a Spellcaster</a></li>
                    <li><a href="/about.html">About Us</a></li>
                    <li><a href="/contact.html">Contact</a></li>
                    <li><a href="/saved.html">Saved Profiles</a></li>
                    <li><a href="/my-reviews.html">My Reviews</a></li>
                    <li><a href="/submit-spellcaster.html">Submit a spellcaster</a></li>
                    <li><a href="/log-spellcaster.html">Log a Spellcaster</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <div class="footer-col-title">Blog</div>
                <ul class="footer-links">
                    <li><a href="/blog/">All posts</a></li>
                    <li><a href="/blog/how-to-find-legit-spell-casters">Find Legit Spell Casters</a></li>
                    <li><a href="/blog/best-love-spell-caster-online">Love Spell Casters Guide</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <div class="footer-col-title">Legal</div>
                <ul class="footer-links">
                    <li><a href="/privacy-policy.html">Privacy Policy</a></li>
                    <li><a href="/terms.html">Terms of Service</a></li>
                    <li><a href="/disclaimer.html">Disclaimer</a></li>
                    <li><a href="/faq.html">FAQ</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <div class="footer-col-title">Directory</div>
                <ul class="footer-links">
                    <li><a href="/index.html">All Spell Casters</a></li>
                    <li><a href="/find-spellcaster.html">Find a Spellcaster</a></li>
                    <li><a href="/submit-spellcaster.html">Submit a spellcaster</a></li>
                    <li><a href="/log-spellcaster.html">Log a Spellcaster</a></li>
                    <li><a href="/faq.html">FAQ</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <div class="footer-col-title">Browse by Specialty</div>
                <ul class="footer-links">
                    <li><a href="/love-spell-casters.html">Love Spell Casters</a></li>
                    <li><a href="/money-spell-casters.html">Money Spell Casters</a></li>
                    <li><a href="/protection-spell-casters.html">Protection Spell Casters</a></li>
                    <li><a href="/reconciliation-spell-casters.html">Reconciliation Spell Casters</a></li>
                    <li><a href="/hex-and-curse-removal.html">Hex &amp; Curse Removal</a></li>
                    <li><a href="/cord-cutting-spellcasters.html">Cord Cutting spellcasters</a></li>
                    <li><a href="/banishment-spell-casters.html">Banishment Spell Casters</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <div class="footer-col-title">More Specialties</div>
                <ul class="footer-links">
                    <li><a href="/court-case-spell-casters.html">Court Case Spell Casters</a></li>
                    <li><a href="/fertility-spell-casters.html">Fertility Spell Casters</a></li>
                    <li><a href="/road-opener-spell-casters.html">Road Opener Spell Casters</a></li>
                    <li><a href="/obsession-spell-casters.html">Obsession Spell Casters</a></li>
                    <li><a href="/revenge-spell-casters.html">Revenge Spell Casters</a></li>
                    <li><a href="/beauty-spell-casters.html">Beauty Spell Casters</a></li>
                </ul>
            </div>
        </div>
        <div class="footer-bottom">
            <span class="footer-copy">© MMXXVI Witch Weekly. All rights reserved.</span>
            <div class="footer-bottom-links">
                <a href="/privacy-policy.html">Privacy</a>
                <a href="/terms.html">Terms</a>
                <a href="/disclaimer.html">Disclaimer</a>
            </div>
        </div>
    `;
})();

(function () {
    var FORM_ID = '05686b29-10be-456f-b0cd-291291d4dc22';
    var POPUP_KEY = 'ww-subscribe-popup-seen';

    function seen(key) {
        try { return localStorage.getItem(key) === '1'; } catch (e) { return false; }
    }
    function mark(key) {
        try { localStorage.setItem(key, '1'); } catch (e) {}
    }
    function mountForm(slot) {
        if (!slot || slot.querySelector('script, iframe')) return;
        var script = document.createElement('script');
        script.async = true;
        script.src = 'https://subscribe-forms.beehiiv.com/v3/loader.js';
        script.setAttribute('data-beehiiv-form', FORM_ID);
        slot.appendChild(script);
    }
    function pathName() {
        return (location.pathname || '/').replace(/\/+$/, '') || '/';
    }

    var path = pathName();
    var isIndex = path === '/' || path === '/index.html';
    var isProfile = /\/spellcasters\/[^/]+/.test(path) || /\/profile\.html$/.test(path) || /\/spellcaster-profile\.html$/.test(path);

    if (isIndex) {
        var section = document.createElement('section');
        section.className = 'ww-sub-section';
        section.id = 'wwSubscribe';
        section.setAttribute('aria-label', 'Subscribe');
        section.innerHTML = '<div class="ww-sub-slot"></div>';
        var footer = document.getElementById('siteFooter');
        if (footer && footer.parentNode) footer.parentNode.insertBefore(section, footer);
        else document.body.appendChild(section);
        mountForm(section.querySelector('.ww-sub-slot'));
    }

    if (isProfile && !seen(POPUP_KEY)) {
        var pop = document.createElement('div');
        pop.className = 'ww-sub-pop';
        pop.hidden = true;
        pop.innerHTML = '<div class="ww-sub-pop-card" role="dialog" aria-modal="true" aria-label="Subscribe">' +
            '<button type="button" class="ww-sub-close">Close</button>' +
            '<div class="ww-sub-slot"></div>' +
            '<button type="button" class="ww-sub-cancel">Not now</button></div>';
        document.body.appendChild(pop);
        var opened = false;
        function openPop() {
            if (opened || seen(POPUP_KEY)) return;
            var y = window.scrollY;
            var maxScroll = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
            if (y < 160 && y / maxScroll < 0.45) return;
            opened = true;
            mark(POPUP_KEY);
            pop.hidden = false;
            mountForm(pop.querySelector('.ww-sub-slot'));
            window.removeEventListener('scroll', openPop);
        }
        function closePop() {
            mark(POPUP_KEY);
            pop.hidden = true;
        }
        pop.querySelector('.ww-sub-close').addEventListener('click', closePop);
        pop.querySelector('.ww-sub-cancel').addEventListener('click', closePop);
        pop.addEventListener('click', function (e) {
            if (e.target === pop) closePop();
        });
        window.addEventListener('scroll', openPop, { passive: true });
    }
})();
