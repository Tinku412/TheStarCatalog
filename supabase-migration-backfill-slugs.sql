-- Give every profile a URL slug so it can have a clean, indexable address:
--   https://witchweekly.com/spellcasters/<slug>
-- Profiles without a slug can only be reached through /profile.html?id=..., which search engines should not index.
-- Safe to run more than once: it only touches rows where slug is empty.

with candidates as (
    select
        id,
        nullif(
            trim(both '-' from regexp_replace(lower(coalesce(professional_name, personal_name, '')), '[^a-z0-9]+', '-', 'g')),
            ''
        ) as base
    from public.sc_profiles
    where slug is null or btrim(slug) = ''
),
numbered as (
    select
        c.id,
        c.base,
        row_number() over (partition by c.base order by c.id) as rn
    from candidates c
    where c.base is not null
)
update public.sc_profiles p
set slug = case
    when n.rn = 1 and not exists (select 1 from public.sc_profiles x where x.slug = n.base and x.id <> p.id) then n.base
    else n.base || '-' || substr(p.id::text, 1, 6)
end
from numbered n
where p.id = n.id;

-- Check the result
select id, professional_name, slug from public.sc_profiles order by created_at desc;
