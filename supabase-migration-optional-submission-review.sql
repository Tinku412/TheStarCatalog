-- Optional fields on the review written while submitting a spellcaster.
-- Run this once in the Supabase SQL Editor.

ALTER TABLE sc_reviews ALTER COLUMN reviewer_name DROP NOT NULL;
ALTER TABLE sc_reviews ALTER COLUMN review_text DROP NOT NULL;
ALTER TABLE sc_reviews ALTER COLUMN rating DROP NOT NULL;

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'sc_reviews'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%rating%'
  LOOP
    EXECUTE format('ALTER TABLE sc_reviews DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE sc_reviews
  DROP CONSTRAINT IF EXISTS sc_reviews_rating_range;
ALTER TABLE sc_reviews
  ADD CONSTRAINT sc_reviews_rating_range
  CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5));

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
  v_images text;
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

  v_name := NULLIF(btrim(COALESCE(r->>'reviewer_name', '')), '');
  v_email := NULLIF(lower(btrim(COALESCE(r->>'reviewer_email', ''))), '');
  v_text := NULLIF(btrim(COALESCE(r->>'review_text', '')), '');
  v_comm := NULLIF(r->>'rating_communication', '')::int;
  v_acc := NULLIF(r->>'rating_accuracy', '')::int;
  v_val := NULLIF(r->>'rating_value', '')::int;
  v_rating := NULLIF(r->>'rating', '')::numeric;
  v_images := COALESCE(NULLIF(r->>'image_urls', ''), '[]');

  IF v_comm IS NULL OR v_comm < 1 OR v_comm > 5 THEN v_comm := NULL; END IF;
  IF v_acc IS NULL OR v_acc < 1 OR v_acc > 5 THEN v_acc := NULL; END IF;
  IF v_val IS NULL OR v_val < 1 OR v_val > 5 THEN v_val := NULL; END IF;
  IF v_rating IS NULL OR v_rating < 1 OR v_rating > 5 THEN
    SELECT ROUND(AVG(x)::numeric, 1) INTO v_rating
      FROM unnest(ARRAY[v_comm, v_acc, v_val]) AS x
     WHERE x IS NOT NULL;
  END IF;

  IF v_name IS NULL AND v_email IS NULL AND v_text IS NULL
     AND v_comm IS NULL AND v_acc IS NULL AND v_val IS NULL AND v_rating IS NULL
     AND NULLIF(btrim(COALESCE(r->>'services_purchased', '')), '') IS NULL
     AND NULLIF(btrim(COALESCE(r->>'hire_again', '')), '') IS NULL
     AND NULLIF(btrim(COALESCE(r->>'result_time', '')), '') IS NULL
     AND NULLIF(btrim(COALESCE(r->>'purchase_date', '')), '') IS NULL
     AND v_images IN ('[]', 'null') THEN
    NEW.pending_review := NULL;
    RETURN NEW;
  END IF;

  INSERT INTO sc_reviews (
    profile_id, reviewer_id, reviewer_name, reviewer_email, reviewer_avatar,
    rating, rating_communication, rating_accuracy, rating_value,
    review_text, services_purchased, hire_again, result_time, purchase_date,
    image_urls, is_admin_seeded, is_guest_submission, is_published
  ) VALUES (
    NEW.id, NULL, v_name, v_email, NULL,
    v_rating, v_comm, v_acc, v_val, v_text,
    NULLIF(btrim(COALESCE(r->>'services_purchased', '')), ''),
    NULLIF(btrim(COALESCE(r->>'hire_again', '')), ''),
    NULLIF(btrim(COALESCE(r->>'result_time', '')), ''),
    NULLIF(btrim(COALESCE(r->>'purchase_date', '')), ''),
    v_images, false, true, false
  );

  NEW.pending_review := NULL;
  RETURN NEW;
END;
$$;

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
  v_images text;
  v_published boolean;
BEGIN
  IF p_profile_id IS NULL OR p_review IS NULL THEN
    RETURN;
  END IF;

  r := p_review;
  IF jsonb_typeof(r) = 'string' THEN
    r := (r #>> '{}')::jsonb;
  END IF;

  v_name := NULLIF(btrim(COALESCE(r->>'reviewer_name', '')), '');
  v_email := NULLIF(lower(btrim(COALESCE(r->>'reviewer_email', ''))), '');
  v_text := NULLIF(btrim(COALESCE(r->>'review_text', '')), '');
  v_comm := NULLIF(r->>'rating_communication', '')::int;
  v_acc := NULLIF(r->>'rating_accuracy', '')::int;
  v_val := NULLIF(r->>'rating_value', '')::int;
  v_rating := NULLIF(r->>'rating', '')::numeric;
  v_images := COALESCE(NULLIF(r->>'image_urls', ''), '[]');

  IF v_comm IS NULL OR v_comm < 1 OR v_comm > 5 THEN v_comm := NULL; END IF;
  IF v_acc IS NULL OR v_acc < 1 OR v_acc > 5 THEN v_acc := NULL; END IF;
  IF v_val IS NULL OR v_val < 1 OR v_val > 5 THEN v_val := NULL; END IF;
  IF v_rating IS NULL OR v_rating < 1 OR v_rating > 5 THEN
    SELECT ROUND(AVG(x)::numeric, 1) INTO v_rating
      FROM unnest(ARRAY[v_comm, v_acc, v_val]) AS x
     WHERE x IS NOT NULL;
  END IF;

  IF v_name IS NULL AND v_email IS NULL AND v_text IS NULL
     AND v_comm IS NULL AND v_acc IS NULL AND v_val IS NULL AND v_rating IS NULL
     AND NULLIF(btrim(COALESCE(r->>'services_purchased', '')), '') IS NULL
     AND NULLIF(btrim(COALESCE(r->>'hire_again', '')), '') IS NULL
     AND NULLIF(btrim(COALESCE(r->>'result_time', '')), '') IS NULL
     AND NULLIF(btrim(COALESCE(r->>'purchase_date', '')), '') IS NULL
     AND v_images IN ('[]', 'null') THEN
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
      AND created_at > now() - interval '15 minutes'
      AND COALESCE(review_text, '') = COALESCE(v_text, '')
      AND COALESCE(lower(reviewer_email), '') = COALESCE(v_email, '')
      AND COALESCE(reviewer_name, '') = COALESCE(v_name, '')
  ) THEN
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
    v_images, false, true, COALESCE(v_published, false)
  );

  UPDATE sc_profiles SET pending_review = NULL WHERE id = p_profile_id;
END;
$$;
