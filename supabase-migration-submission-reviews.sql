-- ============================================================================
-- Guest review collected while submitting a spellcaster
-- ============================================================================
-- Run in the Supabase SQL Editor. Safe to re-run.
--
-- A visitor can attach one review while submitting a spellcaster. It is stored
-- in sc_reviews with the same columns as a signed-in review, but it stays
-- unpublished until that spellcaster's status becomes 'approved'.
-- Signing in later with the same email claims the review onto that account.
-- ============================================================================

ALTER TABLE sc_profiles
  ADD COLUMN IF NOT EXISTS pending_review JSONB DEFAULT NULL;

ALTER TABLE sc_reviews
  ADD COLUMN IF NOT EXISTS purchase_date TEXT DEFAULT NULL;

ALTER TABLE sc_reviews
  ADD COLUMN IF NOT EXISTS is_guest_submission BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE sc_reviews
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT true;

-- Existing reviews stay visible. Only new submission reviews start unpublished.
UPDATE sc_reviews SET is_published = true WHERE is_published IS NULL;

-- Hide unpublished reviews from the site, including signed-in visitors.
DROP POLICY IF EXISTS "sc_reviews_public_read" ON sc_reviews;
CREATE POLICY "sc_reviews_public_read" ON sc_reviews
  FOR SELECT
  USING (
    is_published = true
    OR EXISTS (
      SELECT 1 FROM sc_profiles p
      WHERE p.id = sc_reviews.profile_id
        AND p.status = 'approved'
        AND COALESCE(p.is_active, true) = true
    )
  );

-- Rating and review count follow only the reviews that are on the site.
CREATE OR REPLACE FUNCTION sc_update_profile_rating_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
    v_id := COALESCE(NEW.profile_id, OLD.profile_id);
    UPDATE sc_profiles
       SET average_rating = (
               SELECT ROUND(AVG(rating)::NUMERIC, 2)
                 FROM sc_reviews
                WHERE profile_id = v_id
                  AND is_published = true
           ),
           review_count = (
               SELECT COUNT(*)::INTEGER
                 FROM sc_reviews
                WHERE profile_id = v_id
                  AND is_published = true
           )
     WHERE id = v_id;
    RETURN COALESCE(NEW, OLD);
END;
$$;

-- Copy the optional review off the new profile into sc_reviews, then drop the
-- copy from the profile so the email is not kept there.
CREATE OR REPLACE FUNCTION sc_create_submission_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb;
  v_name text;
  v_email text;
  v_text text;
  v_comm int;
  v_acc int;
  v_val int;
  v_rating numeric;
BEGIN
  r := NEW.pending_review;
  IF jsonb_typeof(r) = 'string' THEN
    BEGIN
      r := (r #>> '{}')::jsonb;
    EXCEPTION WHEN others THEN
      RETURN NEW;
    END;
  END IF;
  IF r IS NULL OR r = 'null'::jsonb OR r = '{}'::jsonb THEN
    NEW.pending_review := NULL;
    RETURN NEW;
  END IF;

  v_name := btrim(r->>'reviewer_name');
  v_email := lower(btrim(r->>'reviewer_email'));
  v_text := btrim(r->>'review_text');
  v_comm := NULLIF(r->>'rating_communication', '')::int;
  v_acc := NULLIF(r->>'rating_accuracy', '')::int;
  v_val := NULLIF(r->>'rating_value', '')::int;
  v_rating := NULLIF(r->>'rating', '')::numeric;

  IF v_name IS NULL OR v_name = ''
     OR v_email IS NULL OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     OR v_text IS NULL OR v_text = ''
     OR v_comm IS NULL OR v_comm < 1 OR v_comm > 5
     OR v_acc IS NULL OR v_acc < 1 OR v_acc > 5
     OR v_val IS NULL OR v_val < 1 OR v_val > 5
     OR v_rating IS NULL OR v_rating < 1 OR v_rating > 5 THEN
    NEW.pending_review := NULL;
    RETURN NEW;
  END IF;

  INSERT INTO sc_reviews (
    profile_id, reviewer_id, reviewer_name, reviewer_email, reviewer_avatar,
    rating, rating_communication, rating_accuracy, rating_value,
    review_text, services_purchased, hire_again, result_time, purchase_date,
    image_urls, is_admin_seeded, is_guest_submission, is_published
  ) VALUES (
    NEW.id,
    NULL,
    v_name,
    v_email,
    NULL,
    v_rating,
    v_comm,
    v_acc,
    v_val,
    v_text,
    NULLIF(btrim(COALESCE(r->>'services_purchased', '')), ''),
    NULLIF(btrim(COALESCE(r->>'hire_again', '')), ''),
    NULLIF(btrim(COALESCE(r->>'result_time', '')), ''),
    NULLIF(btrim(COALESCE(r->>'purchase_date', '')), ''),
    COALESCE(NULLIF(r->>'image_urls', ''), '[]'),
    false,
    true,
    false
  );

  NEW.pending_review := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sc_profiles_submission_review ON sc_profiles;
CREATE TRIGGER sc_profiles_submission_review
BEFORE INSERT ON sc_profiles
FOR EACH ROW
EXECUTE FUNCTION sc_create_submission_review();

-- Approving the spellcaster publishes the review that came in with it.
CREATE OR REPLACE FUNCTION sc_publish_submission_reviews()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'approved' THEN
    UPDATE sc_reviews
       SET is_published = true
     WHERE profile_id = NEW.id
       AND is_published = false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sc_profiles_publish_reviews ON sc_profiles;
CREATE TRIGGER sc_profiles_publish_reviews
AFTER UPDATE OF status ON sc_profiles
FOR EACH ROW
EXECUTE FUNCTION sc_publish_submission_reviews();

-- Copy a submission review if the insert trigger did not, including reviews
-- still sitting in pending_review. One guest review per profile and text.
CREATE OR REPLACE FUNCTION sc_save_submission_review(p_profile_id uuid, p_review jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb;
  v_name text;
  v_email text;
  v_text text;
  v_comm int;
  v_acc int;
  v_val int;
  v_rating numeric;
  v_published boolean;
BEGIN
  IF p_profile_id IS NULL OR p_review IS NULL THEN
    RETURN;
  END IF;

  r := p_review;
  IF jsonb_typeof(r) = 'string' THEN
    r := (r #>> '{}')::jsonb;
  END IF;

  v_name := btrim(r->>'reviewer_name');
  v_email := lower(btrim(r->>'reviewer_email'));
  v_text := btrim(r->>'review_text');
  v_comm := NULLIF(r->>'rating_communication', '')::int;
  v_acc := NULLIF(r->>'rating_accuracy', '')::int;
  v_val := NULLIF(r->>'rating_value', '')::int;
  v_rating := NULLIF(r->>'rating', '')::numeric;

  IF v_name IS NULL OR v_name = ''
     OR v_email IS NULL OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     OR v_text IS NULL OR v_text = ''
     OR v_comm IS NULL OR v_comm < 1 OR v_comm > 5
     OR v_acc IS NULL OR v_acc < 1 OR v_acc > 5
     OR v_val IS NULL OR v_val < 1 OR v_val > 5
     OR v_rating IS NULL OR v_rating < 1 OR v_rating > 5 THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM sc_profiles
    WHERE id = p_profile_id
      AND created_at > now() - interval '2 hours'
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM sc_reviews
    WHERE profile_id = p_profile_id
      AND is_guest_submission = true
      AND lower(reviewer_email) = v_email
      AND review_text = v_text
  ) THEN
    UPDATE sc_reviews
       SET is_published = true
     WHERE profile_id = p_profile_id
       AND is_published = false
       AND EXISTS (
         SELECT 1 FROM sc_profiles
         WHERE id = p_profile_id AND status = 'approved'
       );
    RETURN;
  END IF;

  SELECT status = 'approved' INTO v_published FROM sc_profiles WHERE id = p_profile_id;

  INSERT INTO sc_reviews (
    profile_id, reviewer_id, reviewer_name, reviewer_email, reviewer_avatar,
    rating, rating_communication, rating_accuracy, rating_value,
    review_text, services_purchased, hire_again, result_time, purchase_date,
    image_urls, is_admin_seeded, is_guest_submission, is_published
  ) VALUES (
    p_profile_id, NULL, v_name, v_email, NULL,
    v_rating, v_comm, v_acc, v_val, v_text,
    NULLIF(btrim(COALESCE(r->>'services_purchased', '')), ''),
    NULLIF(btrim(COALESCE(r->>'hire_again', '')), ''),
    NULLIF(btrim(COALESCE(r->>'result_time', '')), ''),
    NULLIF(btrim(COALESCE(r->>'purchase_date', '')), ''),
    COALESCE(NULLIF(r->>'image_urls', ''), '[]'),
    false, true, COALESCE(v_published, false)
  );

  UPDATE sc_profiles SET pending_review = NULL WHERE id = p_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION sc_save_submission_review(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sc_save_submission_review(uuid, jsonb) TO anon, authenticated;

-- Reviews already stored, including ones left on the profile, become public
-- once that spellcaster is approved.
INSERT INTO sc_reviews (
  profile_id, reviewer_id, reviewer_name, reviewer_email, reviewer_avatar,
  rating, rating_communication, rating_accuracy, rating_value,
  review_text, services_purchased, hire_again, result_time, purchase_date,
  image_urls, is_admin_seeded, is_guest_submission, is_published
)
SELECT
  p.id,
  NULL,
  btrim(p.pending_review->>'reviewer_name'),
  lower(btrim(p.pending_review->>'reviewer_email')),
  NULL,
  NULLIF(p.pending_review->>'rating', '')::numeric,
  NULLIF(p.pending_review->>'rating_communication', '')::int,
  NULLIF(p.pending_review->>'rating_accuracy', '')::int,
  NULLIF(p.pending_review->>'rating_value', '')::int,
  btrim(p.pending_review->>'review_text'),
  NULLIF(btrim(COALESCE(p.pending_review->>'services_purchased', '')), ''),
  NULLIF(btrim(COALESCE(p.pending_review->>'hire_again', '')), ''),
  NULLIF(btrim(COALESCE(p.pending_review->>'result_time', '')), ''),
  NULLIF(btrim(COALESCE(p.pending_review->>'purchase_date', '')), ''),
  COALESCE(NULLIF(p.pending_review->>'image_urls', ''), '[]'),
  false,
  true,
  (p.status = 'approved')
FROM sc_profiles p
WHERE p.pending_review IS NOT NULL
  AND jsonb_typeof(p.pending_review) = 'object'
  AND btrim(COALESCE(p.pending_review->>'review_text', '')) <> ''
  AND btrim(COALESCE(p.pending_review->>'reviewer_name', '')) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM sc_reviews r
    WHERE r.profile_id = p.id
      AND r.is_guest_submission = true
      AND r.review_text = btrim(p.pending_review->>'review_text')
  );

UPDATE sc_profiles SET pending_review = NULL WHERE pending_review IS NOT NULL;

UPDATE sc_reviews r
   SET is_published = true
  FROM sc_profiles p
 WHERE r.profile_id = p.id
   AND p.status = 'approved'
   AND r.is_published = false;

UPDATE sc_profiles p
   SET average_rating = s.avg_rating,
       review_count = s.cnt
  FROM (
    SELECT profile_id,
           ROUND(AVG(rating)::numeric, 2) AS avg_rating,
           COUNT(*)::int AS cnt
    FROM sc_reviews
    WHERE is_published = true
    GROUP BY profile_id
  ) s
 WHERE p.id = s.profile_id;

-- Attach a published or still-waiting guest review to the account with that email.
CREATE OR REPLACE FUNCTION sc_claim_guest_reviews()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  v_email := lower(btrim(COALESCE(auth.jwt() ->> 'email', '')));
  IF v_email = '' THEN
    RETURN;
  END IF;

  UPDATE sc_reviews
     SET reviewer_id = auth.uid(),
         reviewer_avatar = COALESCE(
           reviewer_avatar,
           auth.jwt() -> 'user_metadata' ->> 'avatar_url'
         )
   WHERE reviewer_id IS NULL
     AND is_guest_submission = true
     AND lower(reviewer_email) = v_email;
END;
$$;

REVOKE ALL ON FUNCTION sc_claim_guest_reviews() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sc_claim_guest_reviews() TO authenticated;
