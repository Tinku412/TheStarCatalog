#!/usr/bin/env python3
"""Prerender the Supabase-backed pages so search engines see real HTML.

What it does (reads only PUBLIC columns with the anon key, writes static files):
  1. spellcasters/<slug>.html   one fully rendered page per approved profile
  2. index.html                 directory table + mobile cards + ItemList schema
  3. *-spell-casters.html etc.  category grids + ItemList schema
  4. sitemap.xml                every public URL, with lastmod and profile images
  5. _redirects                 explicit /spellcasters/<slug> routes (Netlify style hosts)

The live pages still load fresh data with JavaScript and replace the prerendered
markup, so visitors always see current numbers. Re-run after profiles, reviews
or testimonials change:

    python scripts/build_seo.py

Optional environment variables: SUPABASE_URL, SUPABASE_ANON_KEY (defaults are read
from profile.js, which already ships them to every browser).
"""
import datetime as dt
import html
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://witchweekly.com"
LOGO = SITE + "/svgviewer-png-output.png"
SPELL_DIR = ROOT / "spellcasters"

CATEGORY_FILES = [
    ("love-spell-casters.html", "Love Spell Casters"),
    ("money-spell-casters.html", "Money Spell Casters"),
    ("protection-spell-casters.html", "Protection Spell Casters"),
    ("reconciliation-spell-casters.html", "Reconciliation Spell Casters"),
    ("hex-and-curse-removal.html", "Hex & Curse Removal"),
    ("cord-cutting-spellcasters.html", "Cord Cutting Spell Casters"),
    ("banishment-spell-casters.html", "Banishment Spell Casters"),
    ("court-case-spell-casters.html", "Court Case Spell Casters"),
    ("fertility-spell-casters.html", "Fertility Spell Casters"),
    ("road-opener-spell-casters.html", "Road Opener Spell Casters"),
    ("obsession-spell-casters.html", "Obsession Spell Casters"),
    ("revenge-spell-casters.html", "Revenge Spell Casters"),
    ("beauty-spell-casters.html", "Beauty Spell Casters"),
]

STATIC_PAGES = [  # (path, file)  — public pages that belong in the sitemap
    ("/", "index.html"),
    ("/about.html", "about.html"),
    ("/faq.html", "faq.html"),
    ("/contact.html", "contact.html"),
    ("/find-spellcaster.html", "find-spellcaster.html"),
    ("/submit-spellcaster.html", "submit-spellcaster.html"),
    ("/log-review.html", "log-review.html"),
    ("/terms.html", "terms.html"),
    ("/privacy-policy.html", "privacy-policy.html"),
    ("/disclaimer.html", "disclaimer.html"),
    ("/blog/", "blog/index.html"),
    ("/blog/love-spells-that-work", "blog/love-spells-that-work.html"),
    ("/blog/how-much-does-a-spell-cost", "blog/how-much-does-a-spell-cost.html"),
    ("/authors/chandra", "authors/chandra.html"),
    ("/blog/how-to-find-legit-spell-casters", "blog/how-to-find-legit-spell-casters.html"),
    ("/blog/best-love-spell-caster-online", "blog/best-love-spell-caster-online.html"),
] + [("/" + f, f) for f, _ in CATEGORY_FILES]

PROFILE_COLUMNS = ",".join([
    "id", "slug", "professional_name", "personal_name", "one_liner", "description",
    "professional_identity", "specialties", "service_type", "services_offered", "offerings",
    "location", "delivery_time", "response_time", "minimum_price", "average_rating",
    "review_count", "upvotes", "views", "profile_picture_url", "is_verified", "works_online",
    "experience", "active_since", "languages", "provides_proof", "refund_policy",
    "provides_complimentary_recast", "accepts_emergency", "website", "store_link",
    "instagram_link", "reddit_link", "created_at", "updated_at",
])
REVIEW_COLUMNS = ",".join([
    "id", "profile_id", "reviewer_name", "reviewer_avatar", "rating", "rating_communication",
    "rating_accuracy", "rating_value", "review_text", "services_purchased", "hire_again",
    "result_time", "purchase_date", "image_urls", "review_update", "review_updated_at", "created_at",
])
TESTIMONIAL_COLUMNS = "id,profile_id,platform,username,comment_text,source_url,image_urls,created_at"

TESTIMONIAL_ICONS = {
    "reddit": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#FF4500"/><path fill="#fff" d="M19.1 12.05a1.35 1.35 0 0 0-2.28-.96 6.4 6.4 0 0 0-3.28-.92l.75-3.55 2.46.52a.95.95 0 1 0 .1-.46l-2.76-.58a.24.24 0 0 0-.28.17l-.85 3.88a6.4 6.4 0 0 0-3.34.94 1.35 1.35 0 1 0-1.45 2.18c-.02.15-.03.3-.03.46 0 2.38 2.76 4.31 6.16 4.31s6.16-1.93 6.16-4.31c0-.16-.01-.31-.03-.46a1.35 1.35 0 0 0 .59-1.22zM9.15 13.15a.88.88 0 1 1 1.76 0 .88.88 0 0 1-1.76 0zm5.4 2.62c-.83.58-1.93.62-2.66.05a.18.18 0 0 1 .26-.26c.58.43 1.5.4 2.15-.04a.18.18 0 0 1 .25.25zm.14-1.74a.88.88 0 1 1 0-1.76.88.88 0 0 1 0 1.76z"/></svg>',
    "linkedin": '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="3" fill="#0A66C2"/><path fill="#fff" d="M6.7 9.6h2.35V17.4H6.7V9.6zM7.87 6.35a1.37 1.37 0 1 1 0 2.74 1.37 1.37 0 0 1 0-2.74zM11.3 9.6h2.25v1.07h.03c.31-.59 1.08-1.22 2.22-1.22 2.38 0 2.82 1.57 2.82 3.6v4.35h-2.35v-3.86c0-1.04-.02-2.38-1.45-2.38-1.45 0-1.67 1.13-1.67 2.3v3.94H11.3V9.6z"/></svg>',
    "etsy": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#F1641E"/><path fill="#fff" d="M8.2 7.4h6.15v1.55H9.85v2.05h4.05v1.5H9.85v2.15h4.6V16.2H8.2V7.4z"/></svg>',
    "x": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#111"/><path fill="#fff" d="M16.7 6.2h1.7l-3.72 4.25 4.38 5.75h-3.4l-2.43-3.2-2.78 3.2H8.55l3.98-4.55L8.3 6.2h3.48l2.2 2.9 2.72-2.9zm-.6 9.02h.94L9.05 7.12h-1.01l8.06 8.1z"/></svg>',
}
PLATFORM_LABELS = {"reddit": "Reddit", "instagram": "Instagram", "x": "X", "linkedin": "LinkedIn", "etsy": "Etsy"}

ICON_SAVE = '<svg width="11" height="13" viewBox="0 0 12 14" fill="none" aria-hidden="true"><path d="M1 1h10v12l-5-3.5L1 13V1z" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>'
VERIFIED_SVG = '<span class="ast-verified" title="Verified"><svg width="11" height="11" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="6" fill="currentColor"/><path d="M4.5 7l1.8 1.8L9.8 5.4" stroke="#fff" stroke-width="1.5" fill="none"/></svg></span>'
STAR_ICON = '<svg width="9" height="9" viewBox="0 0 12 12" fill="none"><polygon points="6,1 7.5,4.5 11,5 8.5,7.5 9.5,11 6,9 2.5,11 3.5,7.5 1,5 4.5,4.5" fill="currentColor"/></svg>'
UP_ICON = '<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M6.6 4.6V2.8A1.1 1.1 0 0 0 5.5 1.7L3.8 5.6v5h4.7a1.1 1.1 0 0 0 1.1-.9l.6-3.7A1.1 1.1 0 0 0 9.1 4.6H6.6zM2.6 5.6H1.2v5h1.4v-5z" stroke="currentColor" stroke-width="1" stroke-linejoin="round" fill="none"/></svg>'
SAVE_ICON_SM = '<svg width="10" height="10" viewBox="0 0 12 14" fill="none"><path d="M1 1h10v12l-5-3.5L1 13V1z" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>'


# ── small helpers ───────────────────────────────────────────────────────
def esc(s):
    return html.escape("" if s is None else str(s), quote=True)


def read(p):
    return Path(p).read_text(encoding="utf-8-sig")


def write(p, text):
    p = Path(p)
    # leave unchanged files alone, so sitemap <lastmod> only moves when a page really changes
    if p.exists() and p.read_text(encoding="utf-8-sig") == text:
        return
    p.write_text(text, encoding="utf-8", newline="\n")


def truthy(v):
    return v is True or (isinstance(v, str) and v.strip().lower() in ("true", "yes", "1"))


def to_float(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def csv_items(s):
    return [x.strip() for x in str(s or "").split(",") if x.strip()]


def parse_ts(s):
    if not s:
        return None
    try:
        return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError:
        return None


def iso_date(s):
    d = parse_ts(s)
    return d.date().isoformat() if d else None


def human_date(s):
    d = parse_ts(s)
    return "%d %s %d" % (d.day, d.strftime("%b"), d.year) if d else ""


def trim(text, limit):
    text = re.sub(r"\s+", " ", text or "").strip()
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0].rstrip(",.;:- ")
    return cut + "\u2026"


def a_an(word):
    return "an" if word[:1].lower() in "aeiou" else "a"


def profile_url(p):
    return "%s/spellcasters/%s" % (SITE, p["slug"])


def profile_href(p):
    return "/spellcasters/%s" % urllib.parse.quote(p["slug"]) if p.get("slug") else "/profile.html?id=%s" % urllib.parse.quote(p["id"])


def img_url(p):
    return p.get("profile_picture_url") or LOGO


# ── Supabase (public, read-only) ─────────────────────────────────────────
def supabase_config():
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_ANON_KEY")
    if not (url and key):
        src = read(ROOT / "profile.js")
        url = url or re.search(r"SUPABASE_URL\s*=\s*'([^']+)'", src).group(1)
        key = key or re.search(r"SUPABASE_ANON_KEY\s*=\s*'([^']+)'", src).group(1)
    return url.rstrip("/"), key


def fetch_all(path, params, page=1000):
    base, key = supabase_config()
    rows, offset = [], 0
    while True:
        q = dict(params)
        q["limit"], q["offset"] = str(page), str(offset)
        req = urllib.request.Request(
            "%s/rest/v1/%s?%s" % (base, path, urllib.parse.urlencode(q, safe=",()*.")),
            headers={"apikey": key, "Authorization": "Bearer " + key},
        )
        with urllib.request.urlopen(req, timeout=60) as r:
            chunk = json.load(r)
        rows.extend(chunk)
        if len(chunk) < page:
            return rows
        offset += page


def load_data():
    profiles = fetch_all("sc_profiles", {
        "select": PROFILE_COLUMNS, "status": "eq.approved", "is_active": "eq.true", "order": "created_at.desc"})
    reviews = fetch_all("sc_reviews", {
        "select": REVIEW_COLUMNS, "or": "(is_published.is.null,is_published.eq.true)", "order": "created_at.desc"})
    try:
        testimonials = fetch_all("sc_testimonials", {"select": TESTIMONIAL_COLUMNS, "order": "created_at.desc"})
    except Exception as exc:  # table may not exist yet
        print("  (testimonials unavailable: %s)" % exc)
        testimonials = []
    ids = {p["id"] for p in profiles}
    by_rev, by_tes = {}, {}
    for r in reviews:
        if r["profile_id"] in ids:
            by_rev.setdefault(r["profile_id"], []).append(r)
    for t in testimonials:
        if t["profile_id"] in ids:
            by_tes.setdefault(t["profile_id"], []).append(t)
    return profiles, by_rev, by_tes


# ── scoring (mirrors profile.js) ─────────────────────────────────────────
def exact_score(r):
    subs = []
    for k in ("rating_communication", "rating_accuracy", "rating_value"):
        v = to_float(r.get(k))
        if v is not None:
            subs.append(v)
    if subs:
        return round(sum(subs) / len(subs) * 10) / 10
    n = to_float(r.get("rating"))
    return n if n is not None else 0


def fmt_score(n):
    return "%.1f" % (round(float(n) * 10) / 10)


def score_stars(score):
    full = int(score + 1e-9)
    frac = min(1, max(0, score - full))
    out = ""
    for i in range(1, 6):
        if i <= full:
            out += '<span class="star-full">\u2605</span>'
        elif i == full + 1 and frac > 0.01:
            out += '<span class="star-partial" style="--fill:%d%%"><span>\u2605</span><span>\u2605</span></span>' % round(frac * 100)
        else:
            out += '<span class="star-empty">\u2605</span>'
    return out


def rating_summary(reviews, testimonials):
    """(avg, rated_count, total_count) following profile.js updateRatingSummary."""
    scores = [s for s in (exact_score(r) for r in reviews) if s > 0]
    avg = sum(scores) / len(scores) if scores else 0
    return avg, len(scores), len(reviews) + len(testimonials)


# ── directory table (index.html) ─────────────────────────────────────────
def chips(csv, limit):
    items = csv_items(csv)
    if not items:
        return '<span class="ast-td-muted">\u2014</span>'
    out = "".join('<span class="ast-chip">%s</span>' % esc(s) for s in items[:limit])
    if len(items) > limit:
        out += '<span class="ast-td-muted" style="font-size:9px;">+%d</span>' % (len(items) - limit)
    return out


def view_label(p):
    n = int(p.get("views") or 0)
    return "%d view%s" % (n, "" if n == 1 else "s")


def feedback_count(p, tcount):
    return int(p.get("review_count") or 0) + tcount


def index_feedback(p, tcount):
    star_count = int(p.get("review_count") or 0)
    avg = to_float(p.get("average_rating"))
    bits = []
    if star_count > 0 and avg:
        bits.append('<span class="ast-star">\u2605</span><span class="ast-rating-val">%.1f</span> (%d review%s)' % (avg, star_count, "" if star_count == 1 else "s"))
    if tcount > 0:
        bits.append("%d testimonial%s" % (tcount, "" if tcount == 1 else "s"))
    if not bits:
        return '<button type="button" class="ast-review-btn" data-write-review="%s">Write a Review</button>' % esc(p["id"])
    return '<span class="ast-feedback">%s</span>' % " \u00b7 ".join(bits)


def index_row(p, i, tcount):
    avatar = ('<img class="ast-avatar" src="%s" alt="%s" loading="lazy">' % (esc(p["profile_picture_url"]), esc(p["professional_name"]))) \
        if p.get("profile_picture_url") else '<div class="ast-avatar-ph">\u2726</div>'
    return (
        '<tr data-pid="%s">' % esc(p["id"]) +
        '<td class="ast-td-num">%d</td>' % (i + 1) +
        '<td><button class="ast-save-btn" data-save="%s" title="Save" aria-label="Save">%s</button></td>' % (esc(p["id"]), ICON_SAVE) +
        '<td><div class="ast-name-cell">' + avatar +
        '<div class="ast-name-txt">' +
        '<div class="ast-name"><a class="ast-name-link" href="%s">%s</a>%s</div>' % (esc(profile_href(p)), esc(p.get("professional_name") or "\u2014"), VERIFIED_SVG if p.get("is_verified") else "") +
        '<div class="ast-views">%s</div>' % view_label(p) +
        '</div></div></td>' +
        '<td>%s</td>' % ('<span class="ast-chip ast-chip-type">%s</span>' % esc(p["professional_identity"]) if p.get("professional_identity") else '<span class="ast-td-muted">\u2014</span>') +
        '<td class="ast-td-specs">%s</td>' % chips(p.get("specialties"), 2) +
        '<td class="ast-td-muted">%s</td>' % esc(p.get("response_time") or "\u2014") +
        '<td class="ast-td-muted">%s</td>' % esc(p.get("minimum_price") or "\u2014") +
        '<td>%s</td>' % index_feedback(p, tcount) +
        '<td class="ast-actions-cell"><button type="button" class="ast-review-btn" data-contact="%s">Contact</button></td>' % esc(p["id"]) +
        '</tr>'
    )


def mobile_card(p, tcount):
    star_count = int(p.get("review_count") or 0)
    avg = to_float(p.get("average_rating"))
    has_rating = star_count > 0 and avg
    blurb = p.get("one_liner") or " \u00b7 ".join(x for x in (p.get("professional_identity"), p.get("location")) if x)
    views = '<span class="ast-mcard-view-sep" aria-hidden="true">||</span><span class="ast-mcard-views">%s</span>' % view_label(p)
    if has_rating:
        rating = '<div class="ast-mcard-rating"><span><span class="ast-star">\u2605</span>%.1f (%d review%s)</span>%s</div>' % (avg, star_count, "" if star_count == 1 else "s", views)
    elif tcount > 0:
        rating = '<div class="ast-mcard-rating"><span>%d testimonial%s</span>%s</div>' % (tcount, "" if tcount == 1 else "s", views)
    else:
        rating = '<div class="ast-mcard-rating norating"><span>No ratings yet</span>%s</div>' % views
    img = ('<img class="ast-mcard-img" src="%s" alt="%s" loading="lazy">' % (esc(p["profile_picture_url"]), esc(p["professional_name"]))) \
        if p.get("profile_picture_url") else '<div class="ast-mcard-img-ph">\u2726</div>'
    return (
        '<div class="ast-mcard" data-pid="%s" data-href="%s">' % (esc(p["id"]), esc(profile_href(p))) +
        '<button class="ast-mcard-save" data-save="%s" title="Save" aria-label="Save">%s</button>' % (esc(p["id"]), ICON_SAVE) +
        img + '<div class="ast-mcard-body"><div class="ast-mcard-top"><div class="ast-mcard-copy">' +
        '<div class="ast-mcard-name"><a class="ast-name-link" href="%s">%s</a>%s</div>' % (esc(profile_href(p)), esc(p.get("professional_name") or "\u2014"), VERIFIED_SVG if p.get("is_verified") else "") +
        ('<div class="ast-mcard-sub">%s</div>' % esc(blurb) if blurb else "") + rating +
        '</div><div class="ast-mcard-side">' +
        ('<div class="ast-mcard-price">%s</div>' % esc(p["minimum_price"]) if p.get("minimum_price") else "") +
        '<button type="button" class="ast-mcard-contact" data-contact="%s">Contact</button>' % esc(p["id"]) +
        '</div></div></div></div>'
    )


def item_list_schema(name, url, profiles, extra=None):
    data = {
        "@context": "https://schema.org",
        "@type": "ItemList",
        "name": name,
        "url": url,
        "numberOfItems": len(profiles),
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "url": profile_url(p), "name": p.get("professional_name") or "Spell caster"}
            for i, p in enumerate(profiles) if p.get("slug")
        ],
    }
    if extra:
        data.update(extra)
    return '<script type="application/ld+json" id="ssrItemList">\n' + json.dumps(data, indent=2, ensure_ascii=False) + "\n    </script>"


def replace_marker(text, name, inner, required=True):
    pat = re.compile(r"(<!--SSR:%s-->)(.*?)(<!--/SSR:%s-->)" % (name, name), re.S)
    new, n = pat.subn(lambda m: m.group(1) + inner + m.group(3), text, count=1)
    if n == 0 and required:
        raise SystemExit("marker SSR:%s not found" % name)
    return new


def build_index(profiles, tes):
    p = ROOT / "index.html"
    t = read(p)
    rows = "".join(index_row(x, i, len(tes.get(x["id"], []))) for i, x in enumerate(profiles))
    cards = "".join(mobile_card(x, len(tes.get(x["id"], []))) for x in profiles)
    n = len(profiles)
    t = replace_marker(t, "ROWS", rows)
    t = replace_marker(t, "CARDS", cards)
    t = replace_marker(t, "COUNT", "%d spellcaster%s" % (n, "" if n == 1 else "s"))
    t = replace_marker(t, "ITEMLIST", item_list_schema("Spell casters listed on Witch Weekly", SITE + "/", profiles))
    write(p, t)
    print("  index.html: %d profiles" % n)


# ── category pages ───────────────────────────────────────────────────────
ICON_STAR_LG = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,0.8 7.6,4.3 11.4,4.7 8.6,7.3 9.4,11.1 6,9.2 2.6,11.1 3.4,7.3 0.6,4.7 4.4,4.3" fill="currentColor"/></svg>'
ICON_CHECK = '<svg width="10" height="10" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 7.5l2.6 2.6L11 4.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
ICON_USER = '<svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="7" cy="4.6" r="2.6" stroke="currentColor" stroke-width="1.4"/><path d="M1.8 12.4c.4-2.6 2.5-4 5.2-4s4.8 1.4 5.2 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'


def _yes(v):
    return v is True or str(v if v is not None else "").strip().lower() in ("yes", "true")


def category_card(p):
    """Mirrors scCategoryCard.inner() in category-card.js."""
    avg = to_float(p.get("average_rating")) or 0
    rc = int(p.get("review_count") or 0)
    name = p.get("professional_name") or p.get("personal_name") or "spellcaster"
    typ = p.get("professional_identity") or ""

    if rc > 0 and avg:
        rating = '<strong>%.1f</strong> <span class="lsc-c-count">(%d review%s)</span>' % (avg, rc, "" if rc == 1 else "s")
    elif rc > 0:
        rating = '<span class="lsc-c-count">%d review%s</span>' % (rc, "" if rc == 1 else "s")
    else:
        rating = '<span class="lsc-c-count">No reviews yet</span>'

    loc = str(p.get("location") or "").strip()
    if p.get("works_online") is True:
        loc = loc + " \u00b7 Online" if loc else "Online"

    pill = ""
    if p.get("response_time"):
        rt = str(p["response_time"]).strip()
        pill = ("Replies " + rt[:1].lower() + rt[1:]) if re.match(r"within", rt, re.I) else "Replies in " + rt

    bullets = []
    specs = [s.strip() for s in str(p.get("specialties") or "").split(",") if s.strip()][:3]
    if specs:
        bullets.append("Specialties: " + ", ".join(specs))
    if p.get("delivery_time"):
        bullets.append("Delivery: %s" % p["delivery_time"])
    if p.get("experience"):
        bullets.append("Experience: %s" % p["experience"])
    perks = []
    if _yes(p.get("provides_proof")): perks.append("Proof of work")
    if _yes(p.get("refund_policy")): perks.append("Refund policy")
    if _yes(p.get("provides_complimentary_recast")): perks.append("Free recast")
    if _yes(p.get("accepts_emergency")): perks.append("Emergency requests")
    if perks:
        bullets.append("Offers: " + ", ".join(perks))
    elif p.get("languages"):
        bullets.append("Languages: %s" % p["languages"])
    bullets = bullets[:4]

    price_label, price_val = "", ""
    raw = str(p.get("minimum_price") or "").strip()
    if raw:
        price_label, price_val = "From", re.sub(r"^from\s*", "", raw, flags=re.I)
        if price_val[:1] == "<":
            price_label, price_val = "Under", price_val[1:].strip()
    return {"p": p, "name": name, "typ": typ, "avg": avg, "rating": rating, "loc": loc, "pill": pill,
            "bullets": bullets, "price_label": price_label, "price_val": price_val}


def category_card_html(c, noun):
    p = c["p"]
    typ, name = c["typ"], c["name"]
    alt = "%s \u2014 %s, %s" % (name, typ, noun) if typ else "%s \u2014 %s" % (name, noun)
    title = p.get("one_liner") or "%s \u2014 %s" % (typ or "Spellcaster", noun)
    r = int(c["avg"] + 0.5)
    stars = '<span class="lsc-stars" aria-hidden="true">' + "".join(
        '<span class="lsc-star%s">%s</span>' % (" on" if i <= r else "", ICON_STAR_LG) for i in range(1, 6)) + "</span>"
    badges = ""
    if p.get("is_verified") is True or typ:
        badges = '<div class="lsc-c-badges">' + \
            ('<span class="lsc-c-badge verified">%sVerified</span>' % ICON_CHECK if p.get("is_verified") is True else "") + \
            ('<span class="lsc-c-badge">%s</span>' % esc(typ) if typ else "") + "</div>"
    price = ('<div class="lsc-c-price">%s <strong>%s</strong></div>' % (c["price_label"], esc(c["price_val"]))) if c["price_label"] else ""
    return (
        '<article class="lsc-card featured-card profile-card" data-profile-id="%s" data-upvotes="%s" role="listitem">' % (esc(p["id"]), int(p.get("upvotes") or 0)) +
        '<div class="card-image-wrap"><img class="featured-card-img" src="%s" alt="%s" loading="lazy" width="300" height="225">%s</div>' % (esc(img_url(p)), esc(alt), badges) +
        '<div class="featured-card-body"><div class="lsc-c-rating"><div class="lsc-c-rate">%s<span class="lsc-c-rate-text">%s</span></div>' % (stars, c["rating"]) +
        '<div class="card-actions"><button class="action-btn upvote-btn" title="Recommend" aria-label="Recommend %s">%s</button><button class="action-btn bookmark-btn" title="Save" aria-label="Save %s">%s</button></div></div>' % (esc(name), UP_ICON, esc(name), SAVE_ICON_SM) +
        '<h3 class="lsc-c-title">%s</h3>' % esc(title) +
        '<div class="featured-card-name lsc-c-by">%s<a class="lsc-card-link" href="%s">%s</a></div>' % (ICON_USER, esc(profile_href(p)), esc(name)) +
        ('<div class="lsc-c-loc">%s</div>' % esc(c["loc"]) if c["loc"] else "") +
        ('<div class="lsc-c-pill">%s</div>' % esc(c["pill"]) if c["pill"] else "") +
        ('<ul class="lsc-c-list">%s</ul>' % "".join("<li>%s</li>" % esc(b) for b in c["bullets"]) if c["bullets"] else "") +
        price + "</div></article>"
    )


def category_keywords():
    out = {}
    for f, label in CATEGORY_FILES:
        t = read(ROOT / f)
        m = re.search(r"const [A-Z_]*KEYWORDS\s*=\s*\[(.*?)\];", t, re.S)
        out[f] = (label, [k.lower() for k in re.findall(r"'([^']+)'", m.group(1))] if m else [])
    return out


def price_point(p):
    """(amount, is_upper_bound) from values like '< $25' or 'from $50'."""
    raw = str(p.get("minimum_price") or "").strip()
    num = price_number(raw)
    return (float(num), raw.startswith("<")) if num else None


def listing_snapshot(matched, tes):
    """Per-category facts from real listing data, so no two category pages read the same."""
    n = len(matched)
    if not n:
        return ""
    reviewed = sum(1 for p in matched if int(p.get("review_count") or 0) > 0)
    quoted = sum(1 for p in matched if tes.get(p["id"]))
    out = ["%d %s on Witch Weekly currently %s this specialty." % (n, "listing" if n == 1 else "listings", "matches" if n == 1 else "match")]
    if reviewed or quoted:
        bits = []
        if reviewed:
            bits.append("%d %s written reviews" % (reviewed, "has" if reviewed == 1 else "have"))
        if quoted:
            bits.append("%d %s testimonials collected from other sites" % (quoted, "has" if quoted == 1 else "have"))
        out.append(" and ".join(bits) + ".")
    else:
        out.append("None has a review or testimonial yet.")
    prices = sorted((x for x in (price_point(p) for p in matched) if x), key=lambda x: (x[0], not x[1]))
    if prices:
        money = lambda a: "$%g" % a
        low, high = prices[0], prices[-1]
        start = ("under " if low[1] else "") + money(low[0])
        if low[0] == high[0]:
            out.append("Listed starting prices are %s." % (start if low[1] else "from " + start))
        else:
            out.append("Listed starting prices run from %s to %s." % (start, money(high[0])))
    return ('<p class="lsc-snapshot" style="font-family:\'Source Code Pro\',monospace;font-size:12px;line-height:1.6;'
            'color:var(--muted);margin:0 0 20px;max-width:780px">%s</p>' % esc(" ".join(out)))


def build_categories(profiles, tes, cats):
    for f, label in CATEGORY_FILES:
        keywords = cats[f][1]
        p = ROOT / f
        t = read(p)
        noun_m = re.search(r"const label = '([^']+)'", t)
        noun = noun_m.group(1) if noun_m else label.lower().rstrip("s")
        matched = [x for x in profiles if any(k in (x.get("specialties") or "").lower() for k in keywords)]
        # same order as the page query: average_rating desc (nulls last), then newest first
        matched.sort(key=lambda x: x.get("created_at") or "", reverse=True)
        matched.sort(key=lambda x: (to_float(x.get("average_rating")) is None, -(to_float(x.get("average_rating")) or 0)))
        cards = [category_card(x) for x in matched]
        total = len(matched)
        t = replace_marker(t, "GRID", "".join(category_card_html(c, noun) for c in cards[:12]) if cards else
                           '<div class="lsc-empty">No %ss found yet \u2014 be the first to <a href="/submit-spellcaster.html" style="color:var(--accent);">submit one</a>!</div>' % noun)
        t = replace_marker(t, "COUNT", ("%d %s%s found" % (total, noun, "" if total == 1 else "s")) if total else "0 spellcasters")
        if "<!--SSR:ITEMLIST-->" not in t:
            t = t.replace("</head>", "    <!--SSR:ITEMLIST--><!--/SSR:ITEMLIST-->\n</head>", 1)
        schema = item_list_schema("%s listed on Witch Weekly" % label, "%s/%s" % (SITE, f), matched) if matched else ""
        t = replace_marker(t, "ITEMLIST", schema)
        t = replace_marker(t, "SNAPSHOT", listing_snapshot(matched, tes))
        # the "Load more" button is only needed when there is more than one page
        t = re.sub(r'(<div class="lsc-load-more-wrap" id="lscLoadMoreWrap" style="display:)(?:none|block)(;">)',
                   lambda m: m.group(1) + ("block" if total > 12 else "none") + m.group(2), t, count=1)
        write(p, t)
        print("  %s: %d profiles" % (f, total))


# ── profile pages ────────────────────────────────────────────────────────
def format_description(text):
    if not text or not text.strip():
        return '<p style="color:var(--muted);font-style:italic;">No description provided.</p>'
    safe = html.escape(text, quote=False)
    paras = [x.strip() for x in re.split(r"\n{2,}", safe) if x.strip()]
    return "".join("<p>%s</p>" % x.replace("\n", "<br>") for x in paras)


def parse_offerings(p):
    out = []
    for line in re.split(r"\n+", str(p.get("offerings") or "")):
        line = line.strip()
        if not line:
            continue
        parts = re.split(r"\s[-\u2013\u2014]\s", line)
        if len(parts) >= 2:
            out.append({"name": parts[0].strip(), "price": " - ".join(parts[1:]).strip()})
        else:
            out.append({"name": line, "price": ""})
    if not out:
        out = [{"name": s, "price": ""} for s in csv_items(p.get("services_offered"))]
    return out


def fmt_usd(price):
    raw = str(price or "").strip()
    if not raw:
        return "Price on request"
    cleaned = re.sub(r"usd", "", raw, flags=re.I).strip()
    return cleaned if "$" in cleaned else "$" + cleaned


def price_number(price):
    m = re.search(r"(\d+(?:\.\d+)?)", str(price or "").replace(",", ""))
    return m.group(1) if m else None


SOCIAL_SVG = {
    "instagram": '<rect x="2" y="2" width="16" height="16" rx="5" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="10" cy="10" r="3.2" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="14.6" cy="5.4" r="1" fill="currentColor"/>',
    "reddit": '<circle cx="10" cy="11" r="4.6" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="8.4" cy="10.6" r="0.7" fill="currentColor"/><circle cx="11.6" cy="10.6" r="0.7" fill="currentColor"/><path d="M8 12.5c1.1.8 2.9.8 4 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M11 5.8l3-1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="14.8" cy="4.6" r="1.1" stroke="currentColor" stroke-width="1.2" fill="none"/>',
    "website": '<circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M3.5 10h13M10 3c1.9 2.1 1.9 11.9 0 14M10 3c-1.9 2.1-1.9 11.9 0 14" stroke="currentColor" stroke-width="1.3"/>',
    "store": '<path d="M3 7h14l-1 10H4L3 7z" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M6.5 7V5.8a3.5 3.5 0 0 1 7 0V7" stroke="currentColor" stroke-width="1.6"/>',
}


def safe_http(url):
    u = str(url or "").strip()
    return u if re.match(r"^https?://", u, re.I) else ""


def social_links_html(p):
    links = []
    for key, label, kind in (("website", "Website", "website"), ("store_link", "Store", "store"),
                             ("instagram_link", "Instagram", "instagram"), ("reddit_link", "Reddit", "reddit")):
        if safe_http(p.get(key)):
            links.append((label, p[key], kind))
    if not links:
        return '<p class="no-tab-content">No social links added yet.</p>'
    return "".join(
        '\n                <a href="%s" target="_blank" rel="noopener noreferrer nofollow ugc" class="social-link-btn" title="%s">'
        '\n                    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">\n                        %s\n                    </svg>'
        '\n                    <span>%s \u2197</span>\n                </a>\n            ' % (esc(u), label, SOCIAL_SVG[k], label)
        for label, u, k in links)


def services_html(offerings):
    rows = "".join(
        '\n                            <tr>\n                                <td class="svc-col-num">%d</td>\n'
        '                                <td class="svc-col-name">%s</td>\n'
        '                                <td class="svc-col-price">%s</td>\n'
        '                                <td class="svc-col-action">\n                                    <button type="button" class="service-request-btn">Request</button>\n'
        '                                </td>\n                            </tr>\n                        ' % (i + 1, esc(o["name"]), esc(fmt_usd(o["price"]) or "\u2014"))
        for i, o in enumerate(offerings))
    return ('\n                <table class="services-offered-table">\n                    <thead>\n                        <tr>\n'
            '                            <th class="svc-col-num">#</th>\n                            <th class="svc-col-name">Service Name</th>\n'
            '                            <th class="svc-col-price">Price</th>\n                            <th class="svc-col-action"></th>\n'
            '                        </tr>\n                    </thead>\n                    <tbody>%s</tbody>\n                </table>\n            ' % rows)


def image_list(v):
    if isinstance(v, str):
        try:
            v = json.loads(v or "[]")
        except ValueError:
            v = []
    return [u for u in (v or []) if isinstance(u, str) and u.startswith("http")]


def review_card(r):
    score = exact_score(r)
    label = fmt_score(score)
    name = r.get("reviewer_name") or "Guest"
    initial = (r.get("reviewer_name") or "A")[0].upper()
    avatar = ('<img src="%s" alt="%s" class="reviewer-avatar" loading="lazy">' % (esc(r["reviewer_avatar"]), esc(r.get("reviewer_name")))) \
        if r.get("reviewer_avatar") else '<div class="reviewer-avatar-placeholder">%s</div>' % esc(initial)
    imgs = image_list(r.get("image_urls"))
    images = ('<div class="review-images">%s</div>' % "".join(
        '<button type="button" class="review-img-btn" data-sc-image="%s"><img src="%s" alt="Review proof" class="review-img" loading="lazy"></button>' % (esc(u), esc(u)) for u in imgs)) if imgs else ""
    subs = [(k, l) for k, l in (("rating_communication", "Communication"), ("rating_accuracy", "Accuracy"), ("rating_value", "Value")) if r.get(k) is not None]
    sub_html = ""
    if subs:
        sub_html = '\n        <div class="review-sub-ratings">%s\n        </div>\n    ' % "".join(
            '\n                <div class="sub-rating-display">\n                    <span class="sub-rating-display-label">%s</span>\n'
            '                    <span class="sub-rating-display-stars">%s<span style="opacity:0.3;">%s</span></span>\n'
            '                    <span class="sub-rating-display-num">%d/5</span>\n                </div>\n            ' % (l, "\u2605" * int(r[k]), "\u2605" * (5 - int(r[k])), int(r[k])) for k, l in subs)
    pills = "".join(x for x in (
        '<span class="review-meta-pill">Purchased: <strong>%s</strong></span>' % esc(r["purchase_date"]) if r.get("purchase_date") else "",
        '<span class="review-meta-pill">Hire again: <strong>%s</strong></span>' % esc(r["hire_again"]) if r.get("hire_again") else "",
        '<span class="review-meta-pill">Results: <strong>%s</strong></span>' % esc(r["result_time"]) if r.get("result_time") else "") if x)
    services = ""
    if r.get("services_purchased"):
        tags = "".join('<span class="review-service-tag">%s</span>' % x.strip() for x in esc(r["services_purchased"]).split(","))
        services = '<div class="review-services-purchased"><span class="review-services-label">Services Purchased:</span> <span class="review-services-tags">%s</span></div>' % tags
    score_html = ""
    if score > 0:
        score_html = ('<span class="review-score-stars" title="%s out of 5" style="display:inline-flex;align-items:center;font-size:20px;line-height:1;letter-spacing:1px;color:#8a7010;">%s</span>\n'
                      '                    <span class="review-score-num" style="font-family:\'Source Code Pro\', monospace;font-size:18px;font-weight:700;color:#142433;line-height:1;">%s</span>') % (label, score_stars(score), label)
    update = ""
    if r.get("review_update"):
        upd = human_date(r.get("review_updated_at"))
        update = ('<div class="review-update-block"><div class="review-update-label">Reviewer\'s Update</div>'
                  '<p class="review-update-text">%s</p>%s</div>') % (esc(r["review_update"]), ('<span class="review-update-date">Updated on %s</span>' % upd) if upd else "")
    return (
        '<div class="review-card">\n        <div class="review-card-header">\n            %s\n            <div class="reviewer-meta">\n'
        '                <div class="reviewer-name-row" style="display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:10px;flex-wrap:nowrap;">\n'
        '                    <span class="reviewer-name" style="display:inline;white-space:nowrap;">%s</span>\n                    %s\n                </div>\n'
        '                <span class="review-date">Reviewed on %s</span>\n            </div>\n        </div>\n'
        '        <p class="review-text">%s</p>\n        %s\n        %s\n        %s\n        %s\n    %s</div>' % (
            avatar, esc(name), score_html, human_date(r.get("created_at")), esc(r.get("review_text")), sub_html, services,
            ('<div class="review-meta-pills">%s</div>' % pills) if pills else "", images, update)
    )


_icon_seq = [0]


def testimonial_card(t):
    platform = t.get("platform") or ""
    icon = TESTIMONIAL_ICONS.get(platform)
    if platform == "instagram":
        _icon_seq[0] += 1
        gid = "sigs%d" % _icon_seq[0]
        icon = ('<svg viewBox="0 0 24 24" aria-hidden="true"><defs><radialGradient id="%s" cx="30%%" cy="107%%" r="125%%"><stop offset="0%%" stop-color="#fdf497"/><stop offset="35%%" stop-color="#fd5949"/><stop offset="65%%" stop-color="#d6249f"/><stop offset="100%%" stop-color="#285AEB"/></radialGradient></defs>'
                '<rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="url(#%s)"/><rect x="7" y="7" width="10" height="10" rx="5" fill="none" stroke="#fff" stroke-width="1.7"/><circle cx="17.15" cy="6.85" r="1.05" fill="#fff"/></svg>') % (gid, gid)
    icon = icon or TESTIMONIAL_ICONS["x"]
    href = safe_http(t.get("source_url"))
    inner = ('<span class="testimonial-logo">%s</span><span class="testimonial-user">%s</span><span class="testimonial-platform">%s</span>' %
             (icon, esc(t.get("username") or "Anonymous"), esc(PLATFORM_LABELS.get(platform, "Post"))))
    source = ('<a class="testimonial-source" href="%s" target="_blank" rel="noopener noreferrer nofollow ugc">%s</a>' % (esc(href), inner)) if href \
        else '<div class="testimonial-source">%s</div>' % inner
    raw = str(t.get("comment_text") or "")
    long = len(raw) > 500
    quote = ('<span class="testimonial-short">\u201c%s\u2026\u201d</span><span class="testimonial-full" hidden>\u201c%s\u201d</span>' % (esc(raw[:500]), esc(raw))) if long else "\u201c%s\u201d" % esc(raw)
    imgs = image_list(t.get("image_urls"))
    images = ('<div class="review-images">%s</div>' % "".join(
        '<button type="button" class="review-img-btn" data-sc-image="%s"><img src="%s" alt="Testimonial proof" class="review-img" loading="lazy"></button>' % (esc(u), esc(u)) for u in imgs)) if imgs else ""
    return '<article class="review-card testimonial-card">%s<p class="review-text testimonial-quote">%s</p>%s%s</article>' % (
        source, quote, '<button type="button" class="testimonial-more">see more</button>' if long else "", images)


def similar_card(c):
    desc = c.get("one_liner") or ""
    desc = desc[:90] + "\u2026" if len(desc) > 90 else desc
    avg, rc = to_float(c.get("average_rating")), int(c.get("review_count") or 0)
    if rc > 0 and avg:
        rating = "%.1f (%d review%s)" % (avg, rc, "" if rc == 1 else "s")
    elif rc > 0:
        rating = "%d review%s" % (rc, "" if rc == 1 else "s")
    else:
        rating = "No reviews yet"
    raw_price = str(c.get("minimum_price") or "")
    price = (raw_price if raw_price.upper().startswith("FROM") else "FROM " + raw_price) if raw_price else ""
    return (
        '<a href="%s" class="profile-card featured-card similar-caster-card"><div class="card-image-wrap">'
        '<img class="featured-card-img" src="%s" alt="%s" loading="lazy"><div class="card-profession">%s</div></div>'
        '<div class="featured-card-body"><div class="featured-card-top-row"><div class="featured-card-name">%s</div></div>%s'
        '<div class="featured-card-footer"><div class="featured-card-rating"><span class="featured-card-stars">%s</span>'
        '<span class="featured-card-rating-val%s">%s</span></div><div class="featured-card-price">%s</div></div></div></a>' % (
            esc(profile_href(c)), esc(img_url(c)), esc(c.get("professional_name")), esc(c.get("professional_identity") or ""),
            esc(c.get("professional_name") or "Unknown"),
            ('<div class="featured-card-tagline">%s</div>' % esc(desc)) if desc else "",
            STAR_ICON, " rating-val-compact" if rc == 0 else "", esc(rating), esc(price) if price else "&mdash;"))


def profile_summary(p):
    name = p.get("professional_name") or p.get("personal_name") or "This spellcaster"
    typ, loc = p.get("professional_identity"), p.get("location")
    s = ["%s is listed on Witch Weekly as %s %s%s." % (
        name, a_an(typ or "spell caster"), typ.lower() if typ else "spell caster", (" based in " + loc) if loc else "")]
    if p.get("active_since") and p.get("experience"):
        s.append("They have been active since %s and report %s of experience." % (p["active_since"], p["experience"]))
    elif p.get("active_since"):
        s.append("They have been active since %s." % p["active_since"])
    elif p.get("experience"):
        s.append("They report %s of experience." % p["experience"])
    specs = csv_items(p.get("specialties"))
    if specs:
        s.append("Listed specialties: %s." % ", ".join(specs[:6]))
    bits = []
    if p.get("minimum_price"):
        bits.append("their listed starting price is %s" % str(p["minimum_price"]).strip())
    if p.get("response_time"):
        bits.append("typical response time is %s" % str(p["response_time"]).strip().lower())
    if p.get("delivery_time"):
        bits.append("typical delivery time is %s" % str(p["delivery_time"]).strip().lower())
    if bits:
        s.append(bits[0][0].upper() + bits[0][1:] + ("; " + "; ".join(bits[1:]) if len(bits) > 1 else "") + ".")
    policy = []
    if truthy(p.get("provides_proof")):
        policy.append("provide proof of work")
    if truthy(p.get("refund_policy")):
        policy.append("have a refund policy")
    if truthy(p.get("provides_complimentary_recast")) or str(p.get("provides_complimentary_recast")).lower() == "yes":
        policy.append("offer a complimentary recast")
    if policy:
        s.append("The listing states that they " + ", ".join(policy[:-1]) + (" and " if len(policy) > 1 else "") + policy[-1] + ".")
    s.append("Witch Weekly does not endorse any listing. Read the reviews below and agree the full price in writing before you pay.")
    return " ".join(s)


def profile_meta(p, reviews, testimonials):
    name = p.get("professional_name") or p.get("personal_name") or "Spell Caster"
    typ = p.get("professional_identity") or ""
    title = "%s Reviews \u2014 %s | Witch Weekly" % (name, typ or "Spell Caster")
    if len(title) > 68:
        title = "%s Reviews | Witch Weekly" % name
    avg, rated, total = rating_summary(reviews, testimonials)
    d = "%s is %s %s%s." % (name, a_an(typ or "spell caster"), typ.lower() if typ else "spell caster", (" based in " + p["location"]) if p.get("location") else "")
    extras = []
    specs = csv_items(p.get("specialties"))
    if rated:
        extras.append(" Rated %.1f/5 from %d review%s." % (avg, rated, "" if rated == 1 else "s"))
    elif total:
        extras.append(" %d community review%s." % (total, "" if total == 1 else "s"))
    if specs:
        extras.append(" Specialties: %s." % ", ".join(specs[:3]))
        extras.append(" Specialties: %s." % ", ".join(specs[:2]))
    if p.get("minimum_price"):
        extras.append(" Price: %s." % str(p["minimum_price"]).strip())
    tail = " Reviews on Witch Weekly."
    used_specs = False
    for e in extras:
        if e.startswith(" Specialties"):
            if used_specs:
                continue
            if len(d + e + tail) > 156:
                continue  # try the shorter specialties variant next
            used_specs = True
        elif len(d + e + tail) > 156:
            continue
        d += e
    d += tail
    return name, title, trim(d, 158)


def profile_schema(p, name, title, desc, reviews, testimonials, cat_pages):
    url = profile_url(p)
    avg, rated, total = rating_summary(reviews, testimonials)
    provider = {
        "@type": "ProfessionalService",
        "@id": url + "#provider",
        "name": name,
        "url": url,
        "description": trim(p.get("one_liner") or desc, 300),
        "image": img_url(p),
    }
    specs = csv_items(p.get("specialties"))
    if specs:
        provider["knowsAbout"] = specs
    if p.get("location"):
        provider["address"] = {"@type": "PostalAddress", "addressLocality": p["location"]}
    if truthy(p.get("works_online")) or p.get("works_online") is None:
        provider["areaServed"] = "Online"
    same = [u for u in (safe_http(p.get("website")), safe_http(p.get("instagram_link")), safe_http(p.get("reddit_link")), safe_http(p.get("store_link"))) if u]
    if same:
        provider["sameAs"] = same
    offers = []
    for o in parse_offerings(p)[:12]:
        offer = {"@type": "Offer", "itemOffered": {"@type": "Service", "name": o["name"]}}
        num = price_number(o["price"])
        if num:
            offer["price"], offer["priceCurrency"] = num, "USD"
        offers.append(offer)
    if offers:
        provider["makesOffer"] = offers
    if rated:
        provider["aggregateRating"] = {"@type": "AggregateRating", "ratingValue": fmt_score(avg), "reviewCount": rated, "bestRating": "5", "worstRating": "1"}
        provider["review"] = [
            {"@type": "Review", "author": {"@type": "Person", "name": r.get("reviewer_name") or "Guest"},
             "datePublished": iso_date(r.get("created_at")), "reviewBody": trim(r.get("review_text"), 600),
             "reviewRating": {"@type": "Rating", "ratingValue": fmt_score(exact_score(r)), "bestRating": "5", "worstRating": "1"}}
            for r in reviews if exact_score(r) > 0 and r.get("review_text")][:10]
    crumbs = [{"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"}]
    if cat_pages:
        crumbs.append({"@type": "ListItem", "position": 2, "name": cat_pages[0][1], "item": "%s/%s" % (SITE, cat_pages[0][0])})
    crumbs.append({"@type": "ListItem", "position": len(crumbs) + 1, "name": name, "item": url})
    page = {
        "@type": "ProfilePage", "@id": url + "#profilepage", "url": url, "name": title, "description": desc,
        "inLanguage": "en", "isPartOf": {"@id": SITE + "/#website"}, "breadcrumb": {"@id": url + "#breadcrumb"},
        "mainEntity": {"@id": url + "#provider"},
    }
    if iso_date(p.get("created_at")):
        page["dateCreated"] = iso_date(p["created_at"])
    if iso_date(p.get("updated_at")):
        page["dateModified"] = iso_date(p["updated_at"])
    graph = [page, provider, {"@type": "BreadcrumbList", "@id": url + "#breadcrumb", "itemListElement": crumbs}]
    return json.dumps({"@context": "https://schema.org", "@graph": graph}, indent=2, ensure_ascii=False)


def profile_keywords(p, name):
    words = [name, name + " reviews"]
    if p.get("professional_identity"):
        words.append(p["professional_identity"].lower() + " reviews")
    words += ["%s spell caster" % s.lower() for s in csv_items(p.get("specialties"))[:4]]
    words.append("spell caster reviews")
    return ", ".join(words)


def profile_head(p, name, title, desc, schema):
    url, img = profile_url(p), img_url(p)
    alt = "%s%s on Witch Weekly" % (name, (" \u2014 " + p["professional_identity"]) if p.get("professional_identity") else "")
    return "\n".join([
        "<!--SEO:HEAD-->",
        "    <title>%s</title>" % html.escape(title, quote=False),
        '    <meta name="description" content="%s">' % esc(desc),
        '    <meta name="keywords" content="%s">' % esc(profile_keywords(p, name)),
        '    <link rel="canonical" id="seoCanonical" href="%s">' % url,
        '    <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">',
        '    <meta name="author" content="Witch Weekly">',
        '    <meta property="og:type"        content="profile">',
        '    <meta property="og:site_name"   content="Witch Weekly">',
        '    <meta property="og:url"         id="ogUrl"   content="%s">' % url,
        '    <meta property="og:title"       id="ogTitle" content="%s">' % esc(title),
        '    <meta property="og:description" id="ogDesc"  content="%s">' % esc(desc),
        '    <meta property="og:image"       id="ogImage" content="%s">' % esc(img),
        '    <meta property="og:image:alt"   id="ogImageAlt" content="%s">' % esc(alt),
        '    <meta name="twitter:card"        content="summary_large_image">',
        '    <meta name="twitter:site"        content="@WitchWeekly">',
        '    <meta name="twitter:title"       id="twitterTitle" content="%s">' % esc(title),
        '    <meta name="twitter:description" id="twitterDesc"  content="%s">' % esc(desc),
        '    <meta name="twitter:image"       id="twitterImage" content="%s">' % esc(img),
        '    <script type="application/ld+json" id="profileSchema">',
        schema.replace("</", "<\\/"),
        "    </script>",
        "    <!--/SEO:HEAD-->",
    ])


def set_inner(t, id_, inner):
    pat = re.compile(r'(<(?P<tag>[a-z0-9]+)\b[^>]*\bid="%s"[^>]*>)(.*?)(</(?P=tag)>)' % re.escape(id_), re.S)
    new, n = pat.subn(lambda m: m.group(1) + inner + m.group(4), t, count=1)
    if n != 1:
        raise SystemExit("profile template: element #%s not found" % id_)
    return new


def set_style(t, id_, style):
    pat = re.compile(r'(<[a-z0-9]+\b[^>]*\bid="%s"[^>]*?)(\s+style="[^"]*")?(\s*>)' % re.escape(id_))
    new, n = pat.subn(lambda m: m.group(1) + ((' style="%s"' % style) if style else "") + m.group(3), t, count=1)
    if n != 1:
        raise SystemExit("profile template: element #%s not found (style)" % id_)
    return new


def build_profile_page(template, p, reviews, testimonials, profiles, cats):
    name, title, desc = profile_meta(p, reviews, testimonials)
    specs = csv_items(p.get("specialties"))
    low = (p.get("specialties") or "").lower()
    cat_pages = [(f, label) for f, (label, kws) in cats.items() if any(k in low for k in kws)]
    schema = profile_schema(p, name, title, desc, reviews, testimonials, cat_pages)
    t = template
    t = re.sub(r"<!--SEO:HEAD-->.*?<!--/SEO:HEAD-->", lambda m: profile_head(p, name, title, desc, schema), t, flags=re.S)
    t = t.replace("<body>", '<body data-prerendered="1">', 1)
    t = t.replace('<div class="profile-container" style="opacity:0;transition:opacity 0.3s ease;">',
                  '<div class="profile-container" style="opacity:1;transition:opacity 0.3s ease;">', 1)
    t = re.sub(r'<img src="" alt="Profile" class="profile-image" id="profileImage">',
               lambda m: '<img src="%s" alt="%s" class="profile-image" id="profileImage" width="400" height="400" fetchpriority="high">' % (
                   esc(img_url(p)), esc("%s \u2014 %s, spell caster on Witch Weekly" % (name, p["professional_identity"]) if p.get("professional_identity") else "%s, spell caster on Witch Weekly" % name)), t, count=1)

    dash = "\u2014"
    t = set_inner(t, "profileName", esc(name))
    t = set_inner(t, "profileTagline", esc(p.get("one_liner") or ""))
    t = set_inner(t, "profileUpvoteCount", str(int(p.get("upvotes") or 0)))
    t = set_inner(t, "breadcrumbName", esc(name))
    t = set_inner(t, "sidebarProfession", esc(p.get("professional_identity") or dash))
    t = set_inner(t, "detailPersonalName", esc(p.get("personal_name") or dash))
    t = set_inner(t, "detailIdentity", esc(p.get("professional_identity") or dash))
    t = set_inner(t, "detailLocation", esc(p.get("location") or dash))
    t = set_inner(t, "detailActiveSince", esc(p.get("active_since") or dash))
    t = set_inner(t, "detailExperience", esc(p.get("experience") or dash))
    t = set_inner(t, "detailResponseTime", esc(p.get("response_time") or "Within 48 hrs"))
    t = set_inner(t, "detailLanguages", esc(p.get("languages") or "English"))
    t = set_inner(t, "detailWorksOnline", "No" if p.get("works_online") is False else "Yes")
    t = set_inner(t, "detailPriceRange", esc(p.get("minimum_price") or dash))
    t = set_inner(t, "detailProof", "Yes" if truthy(p.get("provides_proof")) else "No")
    t = set_inner(t, "detailRefund", "Yes" if truthy(p.get("refund_policy")) else "No")
    t = set_inner(t, "detailDelivery", esc(p.get("delivery_time") or dash))
    t = set_inner(t, "detailRecast", esc(p.get("provides_complimentary_recast") or dash))
    t = set_inner(t, "detailEmergency", esc(p.get("accepts_emergency") or dash))
    t = set_inner(t, "specialtiesTags", "".join('<span class="specialty-tag">%s</span>' % esc(s) for s in specs))
    t = set_inner(t, "profileDescription", format_description(p.get("description")))
    # factual summary above the description (static pages only)
    t = t.replace('<div class="about-text" id="profileDescription">',
                  '<p class="profile-summary">%s</p>\n                        <div class="about-text" id="profileDescription">' % esc(profile_summary(p)), 1)

    offerings = parse_offerings(p)
    if offerings:
        t = set_inner(t, "servicesOfferedCount", "(%d)" % len(offerings))
        t = set_inner(t, "servicesListings", services_html(offerings))
    else:
        t = re.sub(r'(<p class="no-tab-content" id="noServicesMsg") style="display:none;"', r"\1", t, count=1)
    t = set_inner(t, "socialLinksContent", social_links_html(p))

    # reviews + testimonials
    avg, rated, total = rating_summary(reviews, testimonials)
    if total:
        shown = fmt_score(avg) if reviews else ""
        stars = score_stars(avg) if rated else ""
        label = "%d review%s" % (total, "" if total == 1 else "s")
        t = set_style(t, "reviewRatingSummary", "display:flex;align-items:center;gap:5px;")
        t = set_inner(t, "reviewRatingSummary",
                      ('<span style="color:#c9b97a;font-size:14px;line-height:1;">\u2605</span>' if shown else "") +
                      ('<strong style="font-family:\'Source Code Pro\', monospace;font-size:13px;color:var(--navy);">%s</strong>' % shown if shown else "") +
                      '<span style="font-family:\'Source Code Pro\',monospace;font-size:11px;color:var(--muted);letter-spacing:0.02em;">(%s)</span>' % label)
        t = set_style(t, "headerRating", "display:flex;")
        t = set_inner(t, "headerRating",
                      ('<div class="header-rating-stars">%s</div>' % stars if stars else "") +
                      ('<span class="header-rating-score">%s</span>' % shown if shown else "") +
                      '<span class="header-rating-count">%s</span>' % label)
        items = [("r", x.get("created_at") or "", x) for x in reviews] + [("t", x.get("created_at") or "", x) for x in testimonials]
        items.sort(key=lambda i: i[1], reverse=True)
        t = set_inner(t, "reviewsList", "\n".join(review_card(x) if k == "r" else testimonial_card(x) for k, _, x in items[:20]))
    else:
        t = set_inner(t, "reviewsList", '<p class="no-reviews">No reviews yet. Be the first to share your experience.</p>')

    # more like this (same type) + related directory pages
    same = [c for c in profiles if c["id"] != p["id"] and p.get("professional_identity")
            and (c.get("professional_identity") or "").lower() == p["professional_identity"].lower()]
    same.sort(key=lambda c: c.get("created_at") or "", reverse=True)
    same.sort(key=lambda c: -int(c.get("upvotes") or 0))
    if same:
        t = set_inner(t, "similarCastersTitle", "More Like This")
        t = set_inner(t, "similarCastersRow", "".join(similar_card(c) for c in same[:5]))
        t = set_style(t, "similarCastersSection", "")
    links = ['<a href="/%s">%s</a>' % (f, esc(label)) for f, label in cat_pages[:5]]
    links += ['<a href="/">All spell casters</a>', '<a href="/blog/how-to-find-legit-spell-casters">How to find a legit spell caster</a>', '<a href="/blog/how-much-does-a-spell-cost">How much a spell costs</a>', '<a href="/blog/love-spells-that-work">Love spells that work</a>']
    related = ('\n                <div class="profile-section-block" id="relatedPagesSection">\n'
               '                    <h2 class="profile-section-title">Related Directory Pages</h2>\n'
               '                    <nav class="profile-cat-links" aria-label="Related directory pages">%s</nav>\n                </div>\n\n' % "".join(links))
    t = t.replace("                <!-- Back Link -->", related + "                <!-- Back Link -->", 1)
    return t


def build_profiles(profiles, by_rev, by_tes, cats):
    SPELL_DIR.mkdir(exist_ok=True)
    template = read(ROOT / "profile.html")
    keep, count = set(), 0
    for p in profiles:
        slug = (p.get("slug") or "").strip().lower()
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug):
            print("  skipped (no usable slug): %s" % p.get("professional_name"))
            continue
        p["slug"] = slug
        out = SPELL_DIR / (slug + ".html")
        write(out, build_profile_page(template, p, by_rev.get(p["id"], []), by_tes.get(p["id"], []), profiles, cats))
        keep.add(out.name)
        count += 1
    for old in SPELL_DIR.glob("*.html"):  # remove pages for profiles that are gone
        if old.name != "index.html" and old.name not in keep and 'data-prerendered="1"' in read(old):
            old.unlink()
            print("  removed stale %s" % old.name)
    print("  spellcasters/: %d profile pages" % count)
    return keep


# ── sitemap + redirects ──────────────────────────────────────────────────
def file_lastmod(rel):
    path = ROOT / rel
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%cs", "--", rel], cwd=ROOT, capture_output=True, text=True, timeout=20).stdout.strip()
    except Exception:
        out = ""
    m = dt.datetime.fromtimestamp(path.stat().st_mtime).date().isoformat() if path.exists() else ""
    return max(x for x in (out, m) if x) if (out or m) else dt.date.today().isoformat()


def build_sitemap(profiles, by_rev, by_tes):
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemaentry/sitemap-image/1.1">'.replace(
                 "http://www.google.com/schemaentry/sitemap-image/1.1", "http://www.google.com/schemas/sitemap-image/1.1")]
    for path, rel in STATIC_PAGES:
        lines.append("  <url><loc>%s%s</loc><lastmod>%s</lastmod></url>" % (SITE, path, file_lastmod(rel)))
    for p in profiles:
        if not p.get("slug"):
            continue
        dates = [iso_date(p.get("updated_at")), iso_date(p.get("created_at"))]
        dates += [iso_date(r.get("created_at")) for r in by_rev.get(p["id"], [])]
        dates += [iso_date(t.get("created_at")) for t in by_tes.get(p["id"], [])]
        last = max(d for d in dates if d) if any(dates) else dt.date.today().isoformat()
        image = ""
        if p.get("profile_picture_url"):
            image = "<image:image><image:loc>%s</image:loc><image:title>%s</image:title></image:image>" % (
                html.escape(p["profile_picture_url"], quote=False), html.escape((p.get("professional_name") or "") + " profile photo", quote=False))
        lines.append("  <url><loc>%s</loc><lastmod>%s</lastmod>%s</url>" % (profile_url(p), last, image))
    lines.append("</urlset>")
    write(ROOT / "sitemap.xml", "\n".join(lines) + "\n")
    print("  sitemap.xml: %d URLs" % (len(STATIC_PAGES) + len([p for p in profiles if p.get("slug")])))


def build_redirects(slugs):
    path = ROOT / "_redirects"
    t = read(path)
    block = "\n".join("/spellcasters/%s  /spellcasters/%s.html  200" % (s, s) for s in sorted(slugs))
    t = re.sub(r"(# BEGIN GENERATED PROFILE ROUTES[^\n]*\n).*?(# END GENERATED PROFILE ROUTES)",
               lambda m: m.group(1) + (block + "\n" if block else "") + m.group(2), t, flags=re.S)
    write(path, t)
    print("  _redirects: %d profile routes" % len(slugs))


def main():
    print("Fetching public data from Supabase \u2026")
    profiles, by_rev, by_tes = load_data()
    print("  %d approved profiles, %d reviews, %d testimonials" % (
        len(profiles), sum(len(v) for v in by_rev.values()), sum(len(v) for v in by_tes.values())))
    cats = category_keywords()
    print("Rendering \u2026")
    slugs = build_profiles(profiles, by_rev, by_tes, cats)
    build_index(profiles, by_tes)
    build_categories(profiles, by_tes, cats)
    build_sitemap(profiles, by_rev, by_tes)
    build_redirects({n[:-5] for n in slugs})
    print("Done.")


if __name__ == "__main__":
    sys.exit(main())
