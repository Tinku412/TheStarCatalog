// ============================================
// SUPABASE CONFIGURATION
// ============================================
const SUPABASE_URL      = 'https://uapjfrxjjpotmvpuidsq.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhcGpmcnhqanBvdG12cHVpZHNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAxMjcxMzAsImV4cCI6MjA3NTcwMzEzMH0.NAFy5Iqs6xm39R42yxBHpjxdBmT66cB7l9LcpULUGoI';

/** Default site owner — auto-assigned on new community submissions */
const DEFAULT_OWNER_USER_ID = 'a6316b86-f6dd-4fee-9449-b125eafd97e8';

let supabaseClient;

function userCanEditProfile(user, profile) {
    if (!user || !profile) return false;
    return user.id === profile.owner_user_id || user.id === profile.caster_user_id;
}

// ─ Edit mode state ────────────────────────────────────────────────────────────
let editProfileId   = null;   // set when ?edit=<id> is in the URL
let editCurrentPic  = null;   // URL of the existing profile picture

function buildOfferingRow() {
    const row = document.createElement('div');
    row.className = 'offering-row';
    row.innerHTML = `
        <input type="text" name="offeringName[]" placeholder="Offering (e.g. Love Binding)">
        <input type="text" name="offeringPrice[]" placeholder="Price (e.g. from $75)">
        <button type="button" class="offering-remove-btn" aria-label="Remove offering row">×</button>
    `;
    return row;
}

// ============================================
// SLUG GENERATION
// ============================================
function generateSlug(name) {
    return (name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // strip accents (é → e)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

/** Build slug from professional name, falling back to personal name. */
function slugFromFormData(formData) {
    const professional = (formData.get('professionalName') || '').trim();
    const personal     = (formData.get('personalName') || '').trim();
    return generateSlug(professional) || generateSlug(personal) || null;
}

/**
 * Insert profile, retrying with -2, -3, … suffixes if slug collides.
 * Avoids a pre-insert SELECT (which can hang or miss rows under RLS).
 */
async function insertProfileWithUniqueSlug(profileData, baseSlug) {
    const slugCandidates = [baseSlug];
    for (let i = 2; i <= 25; i++) slugCandidates.push(`${baseSlug}-${i}`);

    let lastError = null;
    for (const slug of slugCandidates) {
        const payload = { ...profileData, slug };
        const { data, error } = await supabaseClient
            .from('sc_profiles')
            .insert([payload])
            .select('id, slug')
            .limit(1);

        if (!error && data && data.length > 0) {
            return data[0];
        }

        lastError = error;
        const uniqueDetail = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
        if (error?.code === '23505' && uniqueDetail.includes('slug')) continue;

        // Column missing — insert without slug so submission still works, but warn
        if (error?.message?.includes('slug') && /column|schema cache/i.test(error.message)) {
            console.warn('[submit] slug column missing in database — run ALTER TABLE to add it');
            const { slug: _s, ...withoutSlug } = payload;
            const { data: fallbackData, error: fallbackErr } = await supabaseClient
                .from('sc_profiles')
                .insert([withoutSlug])
                .select('id')
                .limit(1);
            if (fallbackErr) throw fallbackErr;
            throw new Error(
                'Profile saved, but the slug column is missing in your database. ' +
                'Run: ALTER TABLE sc_profiles ADD COLUMN IF NOT EXISTS slug TEXT UNIQUE;'
            );
        }

        throw error;
    }

    throw lastError || new Error('Could not generate a unique profile URL slug.');
}

const SUBMIT_DRAFT_KEY = 'addSpellcasterDraft';

function readSubmitDraft() {
    try { return JSON.parse(sessionStorage.getItem(SUBMIT_DRAFT_KEY) || 'null'); }
    catch (e) { return null; }
}

function dataUrlToFile(item) {
    const parts = String(item && item.data || '').split(',');
    if (parts.length < 2) return null;
    const mime = (parts[0].match(/:(.*?);/) || [])[1] || item.type || 'image/jpeg';
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], item.name || 'image.jpg', { type: mime });
}

function fileToDataUrl(file, maxBytes) {
    return new Promise(function (resolve) {
        if (!file || !file.size || file.size > maxBytes) { resolve(null); return; }
        const reader = new FileReader();
        reader.onload = function () { resolve({ name: file.name, type: file.type, data: reader.result }); };
        reader.onerror = function () { resolve(null); };
        reader.readAsDataURL(file);
    });
}

async function saveSubmitDraft() {
    const form = document.getElementById('submitForm');
    const fields = {};
    new FormData(form).forEach(function (value, key) {
        if (value instanceof File) return;
        if (key.slice(-2) === '[]') {
            fields[key] = fields[key] || [];
            fields[key].push(value);
        } else {
            fields[key] = value;
        }
    });
    const pic = document.getElementById('profilePicInput')?.files?.[0];
    const reviewFiles = Array.from(document.getElementById('subReviewImages')?.files || []).slice(0, 2);
    const draft = {
        fields: fields,
        specialties: Array.from(document.getElementById('specialtiesSelect')?.selectedOptions || []).map(function (o) { return o.value; }),
        specialtyCustom: document.getElementById('specialtyCustomTextInput')?.value || '',
        reviewText: document.getElementById('subReviewText')?.value || '',
        servicesPurchased: document.getElementById('subServicesPurchased')?.value || '',
        ratings: window.subReviewRatings || {},
        profilePic: await fileToDataUrl(pic, 1200000),
        reviewImages: (await Promise.all(reviewFiles.map(function (file) { return fileToDataUrl(file, 900000); }))).filter(Boolean),
        publishAfterAuth: true
    };
    try {
        sessionStorage.setItem(SUBMIT_DRAFT_KEY, JSON.stringify(draft));
        return true;
    } catch (e) {
        draft.profilePic = null;
        draft.reviewImages = [];
        try {
            sessionStorage.setItem(SUBMIT_DRAFT_KEY, JSON.stringify(draft));
            return 'partial';
        } catch (err) {
            return false;
        }
    }
}

function restoreSubmitDraft(draft) {
    const form = document.getElementById('submitForm');
    if (!form || !draft) return;
    const fields = draft.fields || {};
    const radioNames = new Set(Array.from(form.querySelectorAll('input[type="radio"]')).map(function (r) { return r.name; }));
    Object.keys(fields).forEach(function (key) {
        if (key.slice(-2) === '[]' || radioNames.has(key)) return;
        const el = form.elements.namedItem(key);
        if (!el || el.type === 'file') return;
        el.value = fields[key] == null ? '' : fields[key];
    });
    radioNames.forEach(function (name) {
        const value = fields[name];
        if (!value) return;
        const match = Array.from(form.querySelectorAll('input[name="' + name + '"]')).find(function (r) { return r.value === value; });
        if (match) match.checked = true;
    });

    const names = fields['offeringName[]'] || [];
    const prices = fields['offeringPrice[]'] || [];
    const rowsWrap = document.getElementById('offeringRows');
    if (rowsWrap && names.length) {
        rowsWrap.innerHTML = '';
        names.forEach(function (name, i) {
            const row = buildOfferingRow();
            row.querySelector('input[name="offeringName[]"]').value = name || '';
            row.querySelector('input[name="offeringPrice[]"]').value = prices[i] || '';
            rowsWrap.appendChild(row);
        });
    }

    if (window.specialtiesSelectInstance && draft.specialties) {
        window.specialtiesSelectInstance.setValue(draft.specialties, true);
    }
    const custom = document.getElementById('specialtyCustomTextInput');
    if (custom && draft.specialtyCustom) custom.value = draft.specialtyCustom;
    const customWrap = document.getElementById('specialtyCustomTextWrap');
    if (customWrap && draft.specialties && draft.specialties.indexOf('Custom / Other') !== -1) customWrap.style.display = 'block';

    const otherWrap = document.getElementById('spellcasterTypeOtherWrap');
    if (otherWrap) otherWrap.style.display = fields.professionalIdentity === 'Other' ? 'block' : 'none';

    if (typeof window.applySubmissionRatings === 'function') window.applySubmissionRatings(draft.ratings);
    const reviewText = document.getElementById('subReviewText');
    if (reviewText) reviewText.value = draft.reviewText || '';
    const servicesPurchased = document.getElementById('subServicesPurchased');
    if (servicesPurchased) servicesPurchased.value = draft.servicesPurchased || '';

    if (draft.profilePic && draft.profilePic.data) {
        window.restoredProfilePicFile = dataUrlToFile(draft.profilePic);
        const preview = document.getElementById('picPreview');
        const wrap = document.getElementById('picPreviewWrap');
        if (preview && wrap) {
            preview.src = draft.profilePic.data;
            wrap.hidden = false;
            window.profilePicCleared = false;
        }
    }
    if (draft.reviewImages && draft.reviewImages.length) {
        window.restoredReviewFiles = draft.reviewImages.map(dataUrlToFile).filter(Boolean);
    }
}

document.addEventListener('DOMContentLoaded', async function () {
    const { createClient } = supabase;
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    const form = document.getElementById('submitForm');
    if (form) form.addEventListener('submit', handleFormSubmit);

    // Profile picture size guard
    document.querySelector('input[name="profilePic"]')?.addEventListener('change', function () {
        if (this.files[0]?.size > 5 * 1024 * 1024) {
            showNotification('Profile picture must be under 5 MB.', 'error');
            this.value = '';
            const preview = document.getElementById('picPreview');
            if (preview) preview.removeAttribute('src');
            const wrap = document.getElementById('picPreviewWrap');
            if (wrap) wrap.hidden = true;
            window.profilePicCleared = true;
        }
    });

    // Dynamic offering rows
    const addRowBtn = document.getElementById('addOfferingRow');
    const rowsWrap  = document.getElementById('offeringRows');
    if (addRowBtn && rowsWrap) {
        addRowBtn.addEventListener('click', () => rowsWrap.appendChild(buildOfferingRow()));
        rowsWrap.addEventListener('click', function (e) {
            const removeBtn = e.target.closest('.offering-remove-btn');
            if (!removeBtn) return;
            const allRows = rowsWrap.querySelectorAll('.offering-row');
            if (allRows.length <= 1) {
                allRows[0].querySelector('input[name="offeringName[]"]').value  = '';
                allRows[0].querySelector('input[name="offeringPrice[]"]').value = '';
                return;
            }
            removeBtn.closest('.offering-row')?.remove();
        });
    }

    // ── Edit mode detection ───────────────────────────────────────────────────
    const params = new URLSearchParams(window.location.search);
    const editId = params.get('edit');
    if (editId) {
        editProfileId = editId;
        document.getElementById('_editProfileId').value = editId;
        // Show a saved confirmation if redirected back after saving
        if (params.get('saved') === '1') {
            setTimeout(() => showSubmitStatusBanner('Your changes have been saved successfully.', 'success'), 300);
            if (window.history.replaceState) {
                const clean = window.location.pathname + '?edit=' + encodeURIComponent(editId);
                window.history.replaceState(null, '', clean);
            }
        }
        loadEditMode(editId);
    }

    if (typeof scAuth !== 'undefined') {
        try { await scAuth.init(supabaseClient, {}); } catch (e) { console.warn(e); }
    }
    const pendingDraft = readSubmitDraft();
    if (pendingDraft && !editId) {
        restoreSubmitDraft(pendingDraft);
        const sessionUser = (typeof scAuth !== 'undefined' && scAuth.currentUser) || null;
        const authRes = sessionUser ? { data: { user: sessionUser } } : await supabaseClient.auth.getUser();
        const signedIn = authRes && authRes.data && authRes.data.user;
        if (pendingDraft.publishAfterAuth && signedIn && form) {
            sessionStorage.removeItem(SUBMIT_DRAFT_KEY);
            handleFormSubmit({ preventDefault: function () {}, target: form });
        }
    }
});

// ============================================
// EDIT MODE — load existing profile into form
// ============================================
async function loadEditMode(profileId) {
    // Verify auth — only the owner should edit
    const { data: { user } } = await supabaseClient.auth.getUser();
    if (!user) {
        showSubmitStatusBanner('Please sign in to edit this profile.', 'error');
        return;
    }

    // Fetch the profile row
    const { data: profiles, error } = await supabaseClient
        .from('sc_profiles')
        .select('*')
        .eq('id', profileId)
        .limit(1);

    if (error || !profiles || profiles.length === 0) {
        showSubmitStatusBanner('We could not find this profile, or you may not have permission to edit it.', 'error');
        return;
    }

    const p = profiles[0];

    if (!userCanEditProfile(user, p)) {
        showSubmitStatusBanner('You are not authorised to edit this profile. Only the assigned owner or caster can make changes.', 'error');
        return;
    }

    // Show edit banner
    const banner = document.getElementById('editModeBanner');
    const nameEl = document.getElementById('editModeProfileName');
    if (banner) banner.style.display = '';
    if (nameEl) nameEl.textContent   = p.professional_name || '';

    // Update page title and submit button
    document.title = 'Edit Profile — ' + (p.professional_name || '');
    document.querySelectorAll('.submit-btn').forEach(b => b.textContent = '✦ Save Changes');

    const form = document.getElementById('submitForm');
    if (!form) return;

    // ── Helper to set a plain input / select / textarea ──────────────────────
    function setField(name, value) {
        if (value == null) return;
        const el = form.elements[name];
        if (!el) return;
        el.value = value;
    }

    // ── Step 1 fields ─────────────────────────────────────────────────────────
    setField('personalName',    p.personal_name);
    setField('professionalName', p.professional_name);
    setField('oneLiner',        p.one_liner);
    setField('description',     p.description);

    // Existing profile picture — show as preview, keep URL for reuse
    if (p.profile_picture_url) {
        editCurrentPic = p.profile_picture_url;
        const preview = document.getElementById('picPreview');
        if (preview) {
            preview.src = p.profile_picture_url;
            const wrap = document.getElementById('picPreviewWrap');
            if (wrap) wrap.hidden = false;
            window.profilePicCleared = false;
        }
    }

    // Specialties — wait for Tom Select to be ready, then set values
    (function trySetSpecialties(attempts) {
        if (window.specialtiesSelectInstance && p.specialties) {
            const vals = p.specialties.split(',').map(s => s.trim()).filter(Boolean);
            // Add any custom values that aren't in the predefined list
            vals.forEach(v => {
                if (!window.specialtiesSelectInstance.options[v]) {
                    window.specialtiesSelectInstance.addOption({ value: v, text: v });
                }
            });
            window.specialtiesSelectInstance.setValue(vals);
        } else if (attempts > 0) {
            setTimeout(() => trySetSpecialties(attempts - 1), 150);
        }
    })(20);

    // ── Step 2 fields ─────────────────────────────────────────────────────────
    // spellcaster type — handle "Other" case
    const typeSelect = form.elements['professionalIdentity'];
    if (typeSelect && p.professional_identity) {
        // Try setting directly
        typeSelect.value = p.professional_identity;
        // If no match, use Other + text
        if (!typeSelect.value) {
            typeSelect.value = 'Other';
            setField('professionalIdentityOther', p.professional_identity);
            const wrap = document.getElementById('spellcasterTypeOtherWrap');
            if (wrap) wrap.style.display = 'block';
        }
    }

    setField('serviceType',      p.service_type);
    setField('experience',       p.experience);
    setField('priceRange',       p.minimum_price);
    setField('deliveryTime',     p.delivery_time);
    setField('providesProof',    p.provides_proof ? 'Yes' : (p.provides_proof === false ? 'No' : ''));
    setField('refund',           p.refund_policy  ? 'Yes' : (p.refund_policy  === false ? 'No' : ''));
    setField('complimentaryRecast', p.provides_complimentary_recast || '');
    setField('acceptsEmergency', p.accepts_emergency);
    setField('location',         p.location);
    setField('activeSince',      p.active_since);
    setField('responseTime',     p.response_time);
    setField('worksOnline',      p.works_online === false ? 'No' : (p.works_online ? 'Yes' : ''));
    setField('languages',        p.languages);

    // Offerings — parse from the saved `offerings` text field (Name — Price\n...)
    if (p.offerings) {
        const rowsWrap = document.getElementById('offeringRows');
        if (rowsWrap) {
            rowsWrap.innerHTML = '';
            const lines = p.offerings.split('\n').filter(l => l.trim());
            lines.forEach((line, i) => {
                const dashIdx = line.indexOf(' — ');
                const name    = dashIdx >= 0 ? line.slice(0, dashIdx).trim() : line.trim();
                const price   = dashIdx >= 0 ? line.slice(dashIdx + 3).trim() : '';
                const row     = buildOfferingRow();
                row.querySelector('input[name="offeringName[]"]').value  = name;
                row.querySelector('input[name="offeringPrice[]"]').value  = price;
                rowsWrap.appendChild(row);
            });
            // If nothing parsed, keep the empty default row
            if (!lines.length) rowsWrap.appendChild(buildOfferingRow());
        }
    }

    // ── Step 3 (contact) fields ───────────────────────────────────────────────
    setField('email',          p.email);
    setField('website',        p.website);
    setField('instagramLink',  p.instagram_link);
    setField('redditLink',     p.reddit_link);
    setField('storeLink',      p.store_link);
}

// ============================================
// USER-FACING MESSAGES & FORM RESET
// ============================================
function friendlySubmitError(err) {
    const msg  = String(err?.message || err || '').toLowerCase();
    const code = String(err?.code || '');

    if (code === '42501' || msg.includes('permission') || msg.includes('policy') || msg.includes('row-level security')) {
        return 'You do not have permission to save this profile. Please sign in with the correct account.';
    }
    if (msg.includes('network') || msg.includes('fetch') || msg.includes('failed to fetch')) {
        return 'Connection problem. Please check your internet connection and try again.';
    }
    if (msg.includes('slug column is missing')) {
        return err.message;
    }
    if (msg.includes('pending_review')) {
        return 'The review could not be saved yet. Run supabase-migration-submission-reviews.sql in the Supabase SQL editor, then submit again.';
    }
    return 'Something went wrong while saving. Please review your details and try again.';
}

function showSubmitStatusBanner(message, type) {
    const banner = document.getElementById('submitStatusBanner');
    if (banner) {
        banner.textContent = message;
        banner.className = 'submit-status-banner ' + type;
        banner.style.display = 'block';
        banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
    }
    showNotification(message, type);
}

function resetSubmitForm() {
    const form = document.getElementById('submitForm');
    if (form) form.reset();
    if (typeof window.resetSubmissionReviewUI === 'function') window.resetSubmissionReviewUI();

    if (window.specialtiesSelectInstance) window.specialtiesSelectInstance.clear();

    const otherWrap = document.getElementById('spellcasterTypeOtherWrap');
    if (otherWrap) otherWrap.style.display = 'none';

    const customWrap = document.getElementById('specialtyCustomTextWrap');
    if (customWrap) customWrap.style.display = 'none';

    const customInput = document.getElementById('specialtyCustomTextInput');
    if (customInput) customInput.value = '';

    const picPreview = document.getElementById('picPreview');
    if (picPreview) picPreview.removeAttribute('src');
    const picWrap = document.getElementById('picPreviewWrap');
    if (picWrap) picWrap.hidden = true;
    window.profilePicCleared = true;

    const picInput = document.getElementById('profilePicInput') || document.querySelector('input[name="profilePic"]');
    if (picInput) picInput.value = '';

    const rowsWrap = document.getElementById('offeringRows');
    if (rowsWrap) {
        rowsWrap.innerHTML = '';
        rowsWrap.appendChild(buildOfferingRow());
    }

    if (typeof window.resetSubmitWizard === 'function') {
        window.resetSubmitWizard();
    } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

// ============================================
// FORM SUBMISSION
// ============================================
async function handleFormSubmit(e) {
    e.preventDefault();

    const submitBtn  = document.querySelector('.submit-btn');
    const origText   = submitBtn?.textContent || 'Add a Spellcaster';
    const statusBanner = document.getElementById('submitStatusBanner');
    if (statusBanner) statusBanner.style.display = 'none';

    if (!editProfileId) {
        const { data: authData } = await supabaseClient.auth.getUser();
        const signedIn = authData && authData.user;
        if (!signedIn) {
            if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving…'; }
            const saved = await saveSubmitDraft();
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origText; }
            if (!saved) {
                showSubmitStatusBanner('Please sign in with Google, then submit again. The browser could not keep a copy of this form.', 'error');
                return;
            }
            if (typeof scAuth !== 'undefined') {
                scAuth.openSignInModal(saved === 'partial'
                    ? 'Sign in with Google to add this spellcaster. Large images could not be kept, so add those again after you sign in.'
                    : 'Sign in with Google to add this spellcaster. Your answers stay on this page and are saved after you sign in.');
            }
            return;
        }
    }

    if (submitBtn) { submitBtn.textContent = 'Submitting…'; submitBtn.disabled = true; }
    if (window.scBusy) window.scBusy(true);

    try {
        const formData = new FormData(e.target);

        // ── Specialties — read from Tom Select multi-select ───────────────────
        const specEl = document.getElementById('specialtiesSelect');
        const selectedSpecs = Array.from(specEl?.selectedOptions || [])
            .map(o => o.value)
            .filter(v => v !== 'Custom / Other');
        const customSpecText = document.getElementById('specialtyCustomTextInput')?.value.trim();
        if (customSpecText) selectedSpecs.push(customSpecText);
        const specialties = selectedSpecs.join(', ');

        // ── spellcaster type — handle "Other (please specify)" ───────────────
        let professionalIdentity = formData.get('professionalIdentity') || '';
        if (professionalIdentity === 'Other') {
            professionalIdentity = (formData.get('professionalIdentityOther') || '').trim() || 'Other';
        }

        // ── Offerings ─────────────────────────────────────────────────────────
        const offeringNames  = formData.getAll('offeringName[]').map(v => String(v || '').trim());
        const offeringPrices = formData.getAll('offeringPrice[]').map(v => String(v || '').trim());
        const structured = offeringNames
            .map((n, i) => ({ name: n, price: offeringPrices[i] || '' }))
            .filter(item => item.name || item.price);
        const servicesOffered = structured.map(i => i.name).filter(Boolean).join(', ');
        const offeringsText   = structured
            .map(i => i.price ? `${i.name || 'Offering'} — ${i.price}` : i.name)
            .filter(Boolean).join('\n');

        // ── Contact check ─────────────────────────────────────────────────────
        const hasContact = formData.get('email') || formData.get('website') ||
                           formData.get('storeLink') || formData.get('instagramLink') ||
                           formData.get('redditLink');
        if (!hasContact) {
            showSubmitStatusBanner('Please add at least one contact method — email, website, Etsy, Instagram, or Reddit.', 'error');
            if (submitBtn) { submitBtn.textContent = origText; submitBtn.disabled = false; }
            return;
        }

        // ── Profile picture — upload to Cloudflare R2 ─────────────────────────
        let picUrl = null;
        const picFile = formData.get('profilePic');
        if (picFile && picFile.size > 0) {
            picUrl = await r2Upload(picFile, 'profile-pictures');
        } else if (window.restoredProfilePicFile) {
            picUrl = await r2Upload(window.restoredProfilePicFile, 'profile-pictures');
        } else if (editProfileId && editCurrentPic && !window.profilePicCleared) {
            picUrl = editCurrentPic;
        }

        // ── Slug (only required for new profiles — kept unchanged on edit) ──────
        const baseSlug = slugFromFormData(formData);
        if (!baseSlug && !editProfileId) {
            showSubmitStatusBanner('Please enter a spellcaster name so we can create a profile page URL.', 'error');
            if (submitBtn) { submitBtn.textContent = origText; submitBtn.disabled = false; }
            return;
        }

        // ── Optional guest review (new submissions only) ─────────────────────
        let pendingReview = null;
        if (!editProfileId && typeof window.submissionReviewStarted === 'function' && window.submissionReviewStarted()) {
            const ratings = window.subReviewRatings || {};
            const rated = ['communication', 'accuracy', 'value']
                .map(function(key) { return Number(ratings[key]) || 0; })
                .filter(function(value) { return value >= 1 && value <= 5; });
            const rating = rated.length
                ? Math.round((rated.reduce(function(sum, value) { return sum + value; }, 0) / rated.length) * 10) / 10
                : null;
            const imageUrls = [];
            let reviewFiles = Array.from(document.getElementById('subReviewImages')?.files || []).slice(0, 2);
            if (!reviewFiles.length && window.restoredReviewFiles && window.restoredReviewFiles.length) {
                reviewFiles = window.restoredReviewFiles.slice(0, 2);
            }
            for (const file of reviewFiles) {
                if (typeof r2Upload !== 'function') break;
                try {
                    imageUrls.push(await r2Upload(file, 'review-images/submissions'));
                } catch (uploadErr) {
                    console.warn('Submission review image upload failed:', uploadErr);
                }
            }
            const { data: reviewAuth } = await supabaseClient.auth.getUser();
            const reviewUser = reviewAuth && reviewAuth.user;
            pendingReview = {
                reviewer_name: (reviewUser && ((reviewUser.user_metadata && reviewUser.user_metadata.full_name) || (reviewUser.email || '').split('@')[0])) || 'Anonymous',
                reviewer_email: (reviewUser && reviewUser.email) ? String(reviewUser.email).trim().toLowerCase() : null,
                rating,
                rating_communication: ratings.communication || null,
                rating_accuracy: ratings.accuracy || null,
                rating_value: ratings.value || null,
                review_text: (document.getElementById('subReviewText')?.value || '').trim(),
                services_purchased: (document.getElementById('subServicesPurchased')?.value || '').trim() || null,
                hire_again: document.querySelector('input[name="subHireAgain"]:checked')?.value || null,
                result_time: document.querySelector('input[name="subResultTime"]:checked')?.value || null,
                purchase_date: document.querySelector('input[name="subPurchaseDate"]:checked')?.value || null,
                image_urls: JSON.stringify(imageUrls),
            };
        }

        // ── Build data payload ─────────────────────────────────────────────────
        const personalName = (formData.get('personalName') || '').trim();
        const practiceName = (formData.get('professionalName') || '').trim();
        // These columns are NOT NULL in sc_profiles. Empty string is allowed; null is not.
        const text = function (value) { return String(value || '').trim(); };
        const profileData = {
            personal_name:         personalName,
            professional_name:     practiceName || personalName,
            profile_picture_url:   picUrl,
            one_liner:             text(formData.get('oneLiner')),
            description:           text(formData.get('description')),
            specialties:           text(specialties),
            professional_identity: text(professionalIdentity),
            service_type:          text(formData.get('serviceType')) || null,
            experience:            text(formData.get('experience')),
            provides_proof:        formData.get('providesProof')    === 'Yes',
            refund_policy:         formData.get('refund')           === 'Yes',
            provides_complimentary_recast: formData.get('complimentaryRecast') || null,
            delivery_time:         text(formData.get('deliveryTime')),
            minimum_price:         text(formData.get('priceRange')),
            email:                 formData.get('email')            || null,
            website:               formData.get('website')          || null,
            store_link:            formData.get('storeLink')        || null,
            instagram_link:        formData.get('instagramLink')    || null,
            reddit_link:           formData.get('redditLink')       || null,
            location:              formData.get('location')         || null,
            active_since:          formData.get('activeSince')      || null,
            response_time:         formData.get('responseTime')     || null,
            languages:             formData.get('languages')        || null,
            works_online:          formData.get('worksOnline')      !== 'No — In-person only',
            services_offered:      servicesOffered                  || null,
            offerings:             offeringsText                    || null,
            accepts_emergency:     formData.get('acceptsEmergency') || null,
        };

        // ── Branch: UPDATE existing profile vs INSERT new ─────────────────────
        if (editProfileId) {
            // Edit mode — UPDATE the existing row (slug stays unchanged)
            const { error: updateErr } = await supabaseClient
                .from('sc_profiles')
                .update(profileData)
                .eq('id', editProfileId);

            if (updateErr) throw updateErr;

            sessionStorage.removeItem(SUBMIT_DRAFT_KEY);
            showSubmitStatusBanner('Your changes have been saved successfully.', 'success');
            if (submitBtn) { submitBtn.textContent = '✦ Save Changes'; submitBtn.disabled = false; }
            if (typeof window.resetSubmitWizard === 'function') window.resetSubmitWizard();

        } else {
            // New submission — INSERT with auto-generated unique slug
            profileData.status        = 'pending';
            profileData.is_active     = false;
            profileData.owner_user_id = DEFAULT_OWNER_USER_ID;
            if (pendingReview) profileData.pending_review = pendingReview;
            // caster_user_id left null — set manually in Supabase when needed

            const inserted = await insertProfileWithUniqueSlug(profileData, baseSlug);
            console.log('[submit] Profile created with slug:', inserted?.slug);
            if (pendingReview && inserted?.id) {
                const { error: reviewErr } = await supabaseClient.rpc('sc_save_submission_review', {
                    p_profile_id: inserted.id,
                    p_review: pendingReview
                });
                if (reviewErr && !/does not exist|schema cache|PGRST202|could not find/i.test(reviewErr.message || '')) {
                    console.warn('Submission review save:', reviewErr.message);
                }
            }

            sessionStorage.removeItem(SUBMIT_DRAFT_KEY);
            window.restoredProfilePicFile = null;
            window.restoredReviewFiles = null;
            showSubmitStatusBanner(
                pendingReview
                    ? 'Thank you! Your spellcaster and review have been submitted. Both appear on the site after the spellcaster is approved. Sign in later with the same email to find the review under My Reviews.'
                    : 'Thank you! Your spellcaster has been submitted. It will appear on the site once it has been reviewed and approved.',
                'success'
            );

            resetSubmitForm();
            if (submitBtn) { submitBtn.textContent = origText; submitBtn.disabled = false; }
        }

    } catch (err) {
        console.error('Submission error:', err);
        showSubmitStatusBanner(friendlySubmitError(err), 'error');
        if (submitBtn) { submitBtn.textContent = origText; submitBtn.disabled = false; }
    } finally {
        if (window.scBusy) window.scBusy(false);
    }
}

// ============================================
// NOTIFICATION
// ============================================
function showNotification(message, type = 'success') {
    const n = document.createElement('div');
    n.className = `notification notification-${type}`;
    n.innerHTML = `<div class="notification-content">
        <span class="notification-icon">${type === 'success' ? '✓' : '✗'}</span>
        <span class="notification-message">${message}</span>
    </div>`;
    document.body.appendChild(n);
    setTimeout(() => n.classList.add('show'), 50);
    setTimeout(() => { n.classList.remove('show'); setTimeout(() => n.remove(), 300); }, 5000);
}
