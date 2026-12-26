// Dynamic review page for one spellcaster: /spellcasters/{slug}/review
(function () {
    'use strict';

    var SUPABASE_URL = 'https://uapjfrxjjpotmvpuidsq.supabase.co';
    var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhcGpmcnhqanBvdG12cHVpZHNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAxMjcxMzAsImV4cCI6MjA3NTcwMzEzMH0.NAFy5Iqs6xm39R42yxBHpjxdBmT66cB7l9LcpULUGoI';
    var COLUMNS = 'id, slug, professional_name, personal_name, professional_identity, profile_picture_url, status, is_active';

    var sc = null;
    var profile = null;
    var ratings = { communication: 0, accuracy: 0, value: 0 };
    var hireAgain = '';
    var imageFiles = [];
    var resumeStarted = false;
    var publishing = false;

    function draftKey() {
        return 'profileReviewDraft:' + ((profile && (profile.slug || profile.id)) || 'unknown');
    }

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

    function resolveRoute() {
        var params = new URLSearchParams(window.location.search);
        var slug = (params.get('slug') || '').trim().toLowerCase();
        var id = (params.get('id') || '').trim();
        if (slug || id) return { slug: slug, id: id };

        var parts = window.location.pathname.replace(/\/$/, '').split('/').filter(Boolean);
        var idx = parts.findIndex(function (p) { return p.toLowerCase() === 'spellcasters'; });
        if (idx >= 0 && parts[idx + 1] && String(parts[idx + 2] || '').toLowerCase() === 'review') {
            return { slug: decodeURIComponent(parts[idx + 1]).toLowerCase().replace(/\.html$/, ''), id: '' };
        }
        return { slug: '', id: '' };
    }

    function spellcasterName() {
        return (profile && (profile.personal_name || profile.professional_name)) || 'this spellcaster';
    }

    function practiceName() {
        return (profile && profile.professional_name) || '';
    }

    function readDraft() {
        try { return JSON.parse(sessionStorage.getItem(draftKey()) || 'null'); }
        catch (e) { return null; }
    }

    function currentDraft(publishAfter) {
        var prev = readDraft() || {};
        return {
            ratings: { communication: ratings.communication, accuracy: ratings.accuracy, value: ratings.value },
            services: document.getElementById('rvServices').value,
            when: document.getElementById('rvWhen').value,
            resultTime: document.getElementById('rvResult').value,
            hireAgain: hireAgain,
            text: document.getElementById('rvText').value,
            step: document.getElementById('rvStep2').hidden ? 1 : 2,
            images: prev.images || [],
            publishAfterAuth: publishAfter === true ? true : (publishAfter === false ? false : !!prev.publishAfterAuth)
        };
    }

    function saveDraft(publishAfter) {
        try { sessionStorage.setItem(draftKey(), JSON.stringify(currentDraft(publishAfter))); }
        catch (e) { console.warn('Could not store the review draft', e); }
    }

    function clearDraft() {
        sessionStorage.removeItem(draftKey());
    }

    function filesToDraft() {
        var files = imageFiles.slice(0, 2);
        if (!files.length) {
            var empty = currentDraft();
            empty.images = [];
            try { sessionStorage.setItem(draftKey(), JSON.stringify(empty)); } catch (e) {}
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
            try { sessionStorage.setItem(draftKey(), JSON.stringify(draft)); }
            catch (e) {
                draft.images = [];
                try { sessionStorage.setItem(draftKey(), JSON.stringify(draft)); } catch (err) {}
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
            var group = document.querySelector('.rv-stars[data-key="' + key + '"]');
            if (!group) return;
            var n = ratings[key] || 0;
            group.querySelectorAll('.star-btn').forEach(function (btn) {
                btn.classList.toggle('lit', Number(btn.dataset.value) <= n);
            });
        });
    }

    function paintHire() {
        document.querySelectorAll('#rvHire button').forEach(function (btn) {
            var on = btn.dataset.value === hireAgain;
            btn.classList.toggle('is-on', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    function renderPreviews() {
        var wrap = document.getElementById('rvPreviews');
        wrap.innerHTML = '';
        imageFiles.forEach(function (file) {
            var img = document.createElement('img');
            img.alt = '';
            img.src = URL.createObjectURL(file);
            wrap.appendChild(img);
        });
    }

    function showStep(step) {
        document.getElementById('rvStep1').hidden = step !== 1;
        document.getElementById('rvStep2').hidden = step !== 2;
        window.scrollTo(0, 0);
    }

    function paintProfile() {
        var name = spellcasterName();
        var practice = practiceName();
        document.title = 'Review ' + name + ' | Witch Weekly';
        document.getElementById('rvName').textContent = name;
        document.getElementById('rvStep1Title').textContent = 'How was your experience with ' + name + '?';
        var practiceEl = document.getElementById('rvPractice');
        if (practice && practice !== name) {
            practiceEl.hidden = false;
            practiceEl.textContent = practice;
        } else {
            practiceEl.hidden = true;
        }
        var photo = document.getElementById('rvPhoto');
        var ph = document.getElementById('rvPhotoPh');
        if (profile.profile_picture_url) {
            photo.src = profile.profile_picture_url;
            photo.alt = name;
            photo.hidden = false;
            ph.hidden = true;
        } else {
            photo.hidden = true;
            ph.hidden = false;
            ph.textContent = (name.charAt(0) || 'S').toUpperCase();
        }
        document.getElementById('rvApp').hidden = false;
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

    function ratingsReady() {
        return !!(ratings.communication && ratings.accuracy && ratings.value);
    }

    async function publishReview() {
        if (publishing || !profile) return;
        if (!ratingsReady()) {
            notify('Rate communication, accuracy, and value before continuing.', 'error');
            showStep(1);
            return;
        }
        var text = document.getElementById('rvText').value.trim();
        if (text.length < 40) {
            notify('Write at least 40 characters so the review is useful to the next person.', 'error');
            return;
        }

        publishing = true;
        var btn = document.getElementById('rvSubmit');
        var original = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Submitting…';
        if (window.scBusy) window.scBusy(true, 'Processing');
        try {
            var userRes = await sc.auth.getUser();
            var user = userRes.data && userRes.data.user;
            if (!user) {
                if (window.scBusy) window.scBusy(false);
                await filesToDraft();
                saveDraft(true);
                if (typeof scAuth !== 'undefined') scAuth.openSignInModal('Please sign in with Google to publish your review. This helps us prevent spam and fake reviews. \n\n We’ll never spam your inbox. Thanks!');
                return;
            }

            saveDraft(false);
            var rating = Math.round(((ratings.communication + ratings.accuracy + ratings.value) / 3) * 10) / 10;
            var imageUrls = [];
            for (var i = 0; i < imageFiles.slice(0, 2).length; i++) {
                if (typeof r2Upload !== 'function') break;
                try {
                    imageUrls.push(await r2Upload(imageFiles[i], 'review-images/' + profile.id));
                } catch (uploadErr) {
                    console.warn('Review image upload failed', uploadErr);
                }
            }

            var payload = {
                profile_id: profile.id,
                reviewer_id: user.id,
                reviewer_name: accountName(user),
                reviewer_email: user.email || null,
                reviewer_avatar: (user.user_metadata && user.user_metadata.avatar_url) || null,
                rating: rating,
                rating_communication: ratings.communication,
                rating_accuracy: ratings.accuracy,
                rating_value: ratings.value,
                review_text: text,
                services_purchased: document.getElementById('rvServices').value.trim() || null,
                hire_again: hireAgain || null,
                result_time: document.getElementById('rvResult').value || null,
                purchase_date: document.getElementById('rvWhen').value || null,
                image_urls: JSON.stringify(imageUrls),
                is_admin_seeded: false
            };
            var inserted = await sc.from('sc_reviews').insert(payload);
            if (inserted.error) throw inserted.error;
            await refreshStats(profile.id);
            clearDraft();
            document.getElementById('rvStep1').hidden = true;
            document.getElementById('rvStep2').hidden = true;
            var status = document.getElementById('rvStatus');
            status.hidden = false;
            var local = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
            var profileHref = profile.slug
                ? (local
                    ? '/profile.html?slug=' + encodeURIComponent(profile.slug)
                    : '/spellcasters/' + encodeURIComponent(profile.slug))
                : '/';
            status.innerHTML = 'Thank you. Your review for ' + esc(spellcasterName()) + ' is published. <a href="' + profileHref + '">View the profile</a>.';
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
        ratings = {
            communication: Number(draft.ratings && draft.ratings.communication) || 0,
            accuracy: Number(draft.ratings && draft.ratings.accuracy) || 0,
            value: Number(draft.ratings && draft.ratings.value) || 0
        };
        hireAgain = draft.hireAgain || '';
        document.getElementById('rvServices').value = draft.services || '';
        document.getElementById('rvWhen').value = draft.when || '';
        document.getElementById('rvResult').value = draft.resultTime || '';
        document.getElementById('rvText').value = draft.text || '';
        imageFiles = (draft.images || []).map(dataUrlToFile).filter(Boolean);
        renderPreviews();
        paintStars();
        paintHire();
        if (draft.step === 2 && ratingsReady()) showStep(2);
    }

    function maybeResume() {
        if (resumeStarted || typeof scAuth === 'undefined' || !scAuth.currentUser) return;
        var draft = readDraft();
        if (!draft || !draft.publishAfterAuth) return;
        resumeStarted = true;
        applyDraft(draft);
        publishReview();
    }

    function buildStars() {
        document.querySelectorAll('.rv-stars').forEach(function (group) {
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

    async function loadProfile(route) {
        var query = sc.from('sc_profiles').select(COLUMNS).eq('status', 'approved').eq('is_active', true);
        if (route.slug) query = query.eq('slug', route.slug);
        else query = query.eq('id', route.id);
        var res = await query.maybeSingle();
        if (res.error || !res.data) return null;
        return res.data;
    }

    document.addEventListener('DOMContentLoaded', async function () {
        sc = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        buildStars();
        if (window.scBusy) window.scBusy(true, 'Processing');

        document.getElementById('rvContinue').addEventListener('click', function () {
            if (!ratingsReady()) {
                notify('Rate communication, accuracy, and value to continue.', 'error');
                return;
            }
            saveDraft();
            showStep(2);
        });
        document.getElementById('rvBack').addEventListener('click', function () {
            saveDraft();
            showStep(1);
        });
        document.getElementById('rvSubmit').addEventListener('click', publishReview);
        document.getElementById('rvHire').addEventListener('click', function (e) {
            var btn = e.target.closest('button');
            if (!btn) return;
            hireAgain = hireAgain === btn.dataset.value ? '' : btn.dataset.value;
            paintHire();
            saveDraft();
        });
        ['rvServices', 'rvWhen', 'rvResult', 'rvText'].forEach(function (id) {
            document.getElementById(id).addEventListener('input', function () { saveDraft(); });
            document.getElementById(id).addEventListener('change', function () { saveDraft(); });
        });
        document.getElementById('rvImages').addEventListener('change', function (e) {
            imageFiles = Array.prototype.slice.call(e.target.files || [], 0, 2);
            renderPreviews();
        });

        try {
            var route = resolveRoute();
            if (!route.slug && !route.id) {
                document.getElementById('rvMissing').hidden = false;
                return;
            }
            profile = await loadProfile(route);
            if (!profile) {
                document.getElementById('rvMissing').hidden = false;
                return;
            }
            paintProfile();
            if (typeof scAuth !== 'undefined') {
                await scAuth.init(sc, { onSignIn: maybeResume });
            }
            applyDraft(readDraft());
            maybeResume();
        } catch (err) {
            console.error(err);
            document.getElementById('rvMissing').hidden = false;
        } finally {
            if (window.scBusy) window.scBusy(false);
        }
    });
})();
