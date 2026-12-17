// Log a Spellcaster — search a listing and publish a review on the page.
(function () {
    'use strict';

    var SUPABASE_URL = 'https://uapjfrxjjpotmvpuidsq.supabase.co';
    var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhcGpmcnhqanBvdG12cHVpZHNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAxMjcxMzAsImV4cCI6MjA3NTcwMzEzMH0.NAFy5Iqs6xm39R42yxBHpjxdBmT66cB7l9LcpULUGoI';
    var DRAFT_KEY = 'logSpellcasterDraft';
    var COLUMNS = 'id, slug, professional_name, personal_name, professional_identity, specialties, minimum_price, review_count';

    var sc = null;
    var profiles = [];
    var selected = null;
    var ratings = { communication: 0, accuracy: 0, value: 0 };
    var hireAgain = '';
    var imageFiles = [];
    var resumeStarted = false;
    var publishing = false;

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function notify(message, type) {
        var notification = document.createElement('div');
        notification.className = 'notification notification-' + (type || 'success');
        notification.innerHTML = '<div class="notification-content"><span class="notification-icon">' +
            (type === 'error' ? '✗' : '✓') + '</span><span class="notification-message"></span></div>';
        notification.querySelector('.notification-message').textContent = message;
        document.body.appendChild(notification);
        setTimeout(function () { notification.classList.add('show'); }, 100);
        setTimeout(function () {
            notification.classList.remove('show');
            setTimeout(function () { notification.remove(); }, 300);
        }, 5000);
    }

    function displayName(p) {
        return (p && (p.professional_name || p.personal_name)) || 'Spellcaster';
    }

    function initial(p) {
        var name = displayName(p).trim();
        return (name.charAt(0) || 'S').toUpperCase();
    }

    function reviewCountLabel(n) {
        n = Number(n) || 0;
        return n + ' review' + (n === 1 ? '' : 's');
    }

    function readDraft() {
        try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); }
        catch (e) { return null; }
    }

    function currentDraft(publishAfter) {
        var prev = readDraft() || {};
        return {
            profileId: selected ? selected.id : (prev.profileId || ''),
            query: document.getElementById('logQuery').value,
            ratings: { communication: ratings.communication, accuracy: ratings.accuracy, value: ratings.value },
            services: document.getElementById('logServices').value,
            when: document.getElementById('logWhen').value,
            resultTime: document.getElementById('logResult').value,
            hireAgain: hireAgain,
            text: document.getElementById('logText').value,
            images: prev.images || [],
            publishAfterAuth: publishAfter === true ? true : (publishAfter === false ? false : !!prev.publishAfterAuth)
        };
    }

    function saveDraft(publishAfter) {
        try {
            sessionStorage.setItem(DRAFT_KEY, JSON.stringify(currentDraft(publishAfter)));
        } catch (e) {
            console.warn('Could not store the review draft', e);
        }
    }

    function clearDraft() {
        sessionStorage.removeItem(DRAFT_KEY);
    }

    function filesToDraft() {
        var files = imageFiles.slice(0, 2);
        if (!files.length) {
            var draft = currentDraft();
            draft.images = [];
            try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (e) {}
            return Promise.resolve();
        }
        return Promise.all(files.map(function (file) {
            return new Promise(function (resolve) {
                if (file.size > 1500000) { resolve(null); return; }
                var reader = new FileReader();
                reader.onload = function () { resolve({ name: file.name, type: file.type, data: reader.result }); };
                reader.onerror = function () { resolve(null); };
                reader.readAsDataURL(file);
            });
        })).then(function (images) {
            var draft = currentDraft(true);
            draft.images = images.filter(Boolean);
            try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); }
            catch (e) {
                draft.images = [];
                try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (err) {}
            }
        });
    }

    function dataUrlToFile(item) {
        var parts = String(item.data || '').split(',');
        if (parts.length < 2) return null;
        var mime = (parts[0].match(/:(.*?);/) || [])[1] || item.type || 'image/jpeg';
        var binary = atob(parts[1]);
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new File([bytes], item.name || 'proof.jpg', { type: mime });
    }

    function paintStars() {
        ['communication', 'accuracy', 'value'].forEach(function (key) {
            var group = document.querySelector('.log-stars[data-key="' + key + '"]');
            if (!group) return;
            var n = ratings[key] || 0;
            group.querySelectorAll('.star-btn').forEach(function (btn) {
                btn.classList.toggle('lit', Number(btn.dataset.value) <= n);
            });
        });
        var vals = [ratings.communication, ratings.accuracy, ratings.value];
        var overall = document.getElementById('logOverall');
        if (vals.some(function (v) { return !v; })) {
            overall.textContent = '– / 5';
            overall.classList.remove('has-score');
            return;
        }
        var avg = Math.round((vals.reduce(function (a, b) { return a + b; }, 0) / 3) * 10) / 10;
        overall.textContent = avg.toFixed(1) + ' / 5';
        overall.classList.add('has-score');
    }

    function paintHire() {
        document.querySelectorAll('#logHire button').forEach(function (btn) {
            var on = btn.dataset.value === hireAgain;
            btn.classList.toggle('is-on', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    function renderPreviews() {
        var wrap = document.getElementById('logPreviews');
        wrap.innerHTML = '';
        imageFiles.forEach(function (file) {
            var img = document.createElement('img');
            img.alt = '';
            img.src = URL.createObjectURL(file);
            wrap.appendChild(img);
        });
    }

    function showFind() {
        document.getElementById('findPanel').hidden = false;
        document.getElementById('reviewPanel').hidden = true;
        document.getElementById('tabFind').classList.add('is-active');
        document.getElementById('tabFind').setAttribute('aria-selected', 'true');
        document.getElementById('tabReview').classList.remove('is-active');
        document.getElementById('tabReview').setAttribute('aria-selected', 'false');
        document.getElementById('tabFind').textContent = 'Find';
    }

    function showReview() {
        if (!selected) return;
        document.getElementById('findPanel').hidden = true;
        document.getElementById('reviewPanel').hidden = false;
        document.getElementById('tabFind').classList.remove('is-active');
        document.getElementById('tabFind').setAttribute('aria-selected', 'false');
        document.getElementById('tabFind').textContent = '✓ Find';
        var reviewTab = document.getElementById('tabReview');
        reviewTab.disabled = false;
        reviewTab.classList.add('is-active');
        reviewTab.setAttribute('aria-selected', 'true');
        document.getElementById('logPicked').innerHTML =
            '<div class="log-avatar">' + esc(initial(selected)) + '</div>' +
            '<div><div class="log-picked-name">' + esc(displayName(selected)) + '</div>' +
            '<div class="log-picked-meta">' + esc(selected.professional_identity || 'Spellcaster') + '</div></div>';
        paintStars();
        paintHire();
    }

    function selectProfile(p) {
        selected = p;
        document.getElementById('tabReview').disabled = false;
        saveDraft();
        showReview();
    }

    function renderResults() {
        var q = document.getElementById('logQuery').value.trim();
        var box = document.getElementById('logResults');
        var noteIn = document.getElementById('logNoteInside');
        var noteOut = document.getElementById('logNoteOutside');
        if (!q) {
            box.hidden = true;
            box.innerHTML = '';
            noteIn.hidden = false;
            noteOut.hidden = true;
            return;
        }
        var needle = q.toLowerCase();
        var matches = profiles.filter(function (p) {
            var hay = [displayName(p), p.professional_identity, p.specialties].join(' ').toLowerCase();
            return hay.indexOf(needle) !== -1;
        }).slice(0, 12);

        var html = '';
        if (!matches.length) {
            html += '<div class="log-empty">No listing matches “' + esc(q) + '”.</div>';
        }
        html += matches.map(function (p, i) {
            var tags = String(p.specialties || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 3);
            var meta = [p.professional_identity || 'Spellcaster', reviewCountLabel(p.review_count)];
            if (p.minimum_price) meta.push(p.minimum_price);
            return '<button type="button" class="log-row" data-index="' + i + '">' +
                '<span class="log-avatar">' + esc(initial(p)) + '</span>' +
                '<span><span class="log-row-name">' + esc(displayName(p)) + '</span>' +
                '<span class="log-row-meta">' + esc(meta.join(' · ')) + '</span>' +
                (tags.length ? '<span class="log-tags">' + tags.map(function (t) {
                    return '<span class="log-tag">' + esc(t) + '</span>';
                }).join('') + '</span>' : '') +
                '</span></button>';
        }).join('');
        html += '<a class="log-add" href="submit-spellcaster.html?name=' + encodeURIComponent(q) + '">' +
            '<span class="log-avatar add">+</span><span>' +
            '<span class="log-add-title">Can’t find them? Add “' + esc(q) + '”</span>' +
            '<span class="log-add-sub">You’ll add a contact link, then write your review.</span></span></a>';

        box.innerHTML = html;
        box.hidden = false;
        noteIn.hidden = true;
        noteOut.hidden = false;
        box.querySelectorAll('.log-row').forEach(function (btn) {
            btn.addEventListener('click', function () {
                selectProfile(matches[Number(btn.dataset.index)]);
            });
        });
    }

    function accountName(user) {
        return (user && (user.user_metadata && user.user_metadata.full_name)) ||
            (user && user.email ? user.email.split('@')[0] : '') || 'Anonymous';
    }

    async function refreshStats(profileId) {
        var res = await sc.from('sc_reviews').select('rating').eq('profile_id', profileId);
        if (res.error) return;
        var list = res.data || [];
        var count = list.length;
        var avg = count ? Math.round((list.reduce(function (s, r) { return s + Number(r.rating || 0); }, 0) / count) * 10) / 10 : null;
        await sc.from('sc_profiles').update({ average_rating: avg, review_count: count }).eq('id', profileId);
    }

    async function publishReview() {
        if (publishing) return;
        if (!selected) { notify('Choose a spellcaster first.', 'error'); showFind(); return; }
        if (!ratings.communication || !ratings.accuracy || !ratings.value) {
            notify('Rate communication, accuracy, and value before publishing.', 'error');
            return;
        }
        var text = document.getElementById('logText').value.trim();
        if (text.length < 40) {
            notify('Write at least 40 characters so the review is useful to the next person.', 'error');
            return;
        }

        publishing = true;
        var btn = document.getElementById('logPublish');
        var original = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Publishing…';
        if (window.scBusy) window.scBusy(true, 'Processing');
        try {
            var userRes = await sc.auth.getUser();
            var user = userRes.data && userRes.data.user;
            if (!user) {
                if (window.scBusy) window.scBusy(false);
                await filesToDraft();
                saveDraft(true);
                if (typeof scAuth !== 'undefined') scAuth.openSignInModal('Sign in with Google to publish this review. Your answers stay on the page.');
                return;
            }

            saveDraft(false);
            var rating = Math.round(((ratings.communication + ratings.accuracy + ratings.value) / 3) * 10) / 10;
            var imageUrls = [];
            for (var i = 0; i < imageFiles.slice(0, 2).length; i++) {
                if (typeof r2Upload !== 'function') break;
                try {
                    imageUrls.push(await r2Upload(imageFiles[i], 'review-images/' + selected.id));
                } catch (uploadErr) {
                    console.warn('Review image upload failed', uploadErr);
                }
            }

            var payload = {
                profile_id: selected.id,
                reviewer_id: user.id,
                reviewer_name: accountName(user),
                reviewer_email: user.email || null,
                reviewer_avatar: (user.user_metadata && user.user_metadata.avatar_url) || null,
                rating: rating,
                rating_communication: ratings.communication,
                rating_accuracy: ratings.accuracy,
                rating_value: ratings.value,
                review_text: text,
                services_purchased: document.getElementById('logServices').value.trim() || null,
                hire_again: hireAgain || null,
                result_time: document.getElementById('logResult').value || null,
                purchase_date: document.getElementById('logWhen').value || null,
                image_urls: JSON.stringify(imageUrls),
                is_admin_seeded: false
            };
            var inserted = await sc.from('sc_reviews').insert(payload);
            if (inserted.error) throw inserted.error;
            await refreshStats(selected.id);
            clearDraft();
            var status = document.getElementById('logStatus');
            status.hidden = false;
            status.innerHTML = 'Review published for ' + esc(displayName(selected)) + '. Thank you. Check the <a href="my-reviews.html">My Reviews</a> page to see your spellcasters and reviews.';
            selected = null;
            ratings = { communication: 0, accuracy: 0, value: 0 };
            hireAgain = '';
            imageFiles = [];
            document.getElementById('logServices').value = '';
            document.getElementById('logWhen').value = '';
            document.getElementById('logResult').value = '';
            document.getElementById('logText').value = '';
            document.getElementById('logQuery').value = '';
            document.getElementById('tabReview').disabled = true;
            renderPreviews();
            paintHire();
            renderResults();
            showFind();
        } catch (err) {
            console.error(err);
            notify(err.message || 'Could not publish the review. Please try again.', 'error');
        } finally {
            publishing = false;
            btn.disabled = false;
            btn.textContent = original;
            if (window.scBusy) window.scBusy(false);
        }
    }

    function applyDraft(draft) {
        if (!draft) return;
        document.getElementById('logQuery').value = draft.query || '';
        renderResults();
        ratings = {
            communication: Number(draft.ratings && draft.ratings.communication) || 0,
            accuracy: Number(draft.ratings && draft.ratings.accuracy) || 0,
            value: Number(draft.ratings && draft.ratings.value) || 0
        };
        hireAgain = draft.hireAgain || '';
        document.getElementById('logServices').value = draft.services || '';
        document.getElementById('logWhen').value = draft.when || '';
        document.getElementById('logResult').value = draft.resultTime || '';
        document.getElementById('logText').value = draft.text || '';
        imageFiles = (draft.images || []).map(dataUrlToFile).filter(Boolean);
        renderPreviews();
        paintStars();
        paintHire();
        if (draft.profileId) {
            var found = profiles.filter(function (p) { return p.id === draft.profileId; })[0];
            if (found) {
                selected = found;
                document.getElementById('tabReview').disabled = false;
                showReview();
            }
        }
    }

    function maybeResume() {
        if (resumeStarted || !scAuth.currentUser) return;
        var draft = readDraft();
        if (!draft || !draft.publishAfterAuth || !draft.profileId) return;
        resumeStarted = true;
        if (!selected || selected.id !== draft.profileId) applyDraft(draft);
        publishReview();
    }

    function buildStars() {
        document.querySelectorAll('.log-stars').forEach(function (group) {
            var key = group.dataset.key;
            for (var n = 1; n <= 5; n++) {
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'star-btn';
                btn.dataset.value = String(n);
                btn.textContent = '★';
                btn.setAttribute('aria-label', n + ' star' + (n === 1 ? '' : 's'));
                btn.addEventListener('click', function (ev) {
                    ratings[key] = Number(ev.currentTarget.dataset.value);
                    paintStars();
                    saveDraft();
                });
                group.appendChild(btn);
            }
        });
    }

    document.addEventListener('DOMContentLoaded', async function () {
        sc = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        buildStars();
        if (window.scBusy) window.scBusy(true, 'Processing');

        document.getElementById('logQuery').addEventListener('input', function () {
            renderResults();
            saveDraft();
        });
        document.getElementById('tabFind').addEventListener('click', showFind);
        document.getElementById('tabReview').addEventListener('click', showReview);
        document.getElementById('logBack').addEventListener('click', showFind);
        document.getElementById('logPublish').addEventListener('click', publishReview);
        document.getElementById('logHire').addEventListener('click', function (e) {
            var btn = e.target.closest('button');
            if (!btn) return;
            hireAgain = hireAgain === btn.dataset.value ? '' : btn.dataset.value;
            paintHire();
            saveDraft();
        });
        ['logServices', 'logWhen', 'logResult', 'logText'].forEach(function (id) {
            document.getElementById(id).addEventListener('input', function () { saveDraft(); });
            document.getElementById(id).addEventListener('change', function () { saveDraft(); });
        });
        document.getElementById('logImages').addEventListener('change', function (e) {
            imageFiles = Array.prototype.slice.call(e.target.files || [], 0, 2);
            renderPreviews();
        });

        try {
            var loaded = await sc.from('sc_profiles').select(COLUMNS).eq('status', 'approved').eq('is_active', true).order('professional_name');
            if (loaded.error) {
                notify('Could not load spellcasters. Refresh and try again.', 'error');
                console.error(loaded.error);
            }
            profiles = loaded.data || [];

            if (typeof scAuth !== 'undefined') {
                await scAuth.init(sc, { onSignIn: maybeResume });
            }
        } finally {
            if (window.scBusy) window.scBusy(false);
        }
        applyDraft(readDraft());
        maybeResume();
    });
})();
