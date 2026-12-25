-- Safe, idempotent security, privacy, 2FA, audit log, and RLS migration.
-- Preserves all existing records and never drops or deletes data.

-- 1. Showcase privacy & engagement columns
ALTER TABLE public.showcase_projects
  ADD COLUMN IF NOT EXISTS public_fields jsonb NOT NULL DEFAULT '{"showAuthorName":true,"showInstitution":true,"showDemoUrl":true,"showGithubUrl":true,"showLinkedInUrl":true}'::jsonb;
ALTER TABLE public.showcase_projects
  ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.showcase_projects
  ADD COLUMN IF NOT EXISTS liked_by jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.showcase_projects
  ADD COLUMN IF NOT EXISTS comments jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Student profiles, TOTP 2FA, verification tokens, and audit logs
CREATE TABLE IF NOT EXISTS public.student_profiles (
  id serial PRIMARY KEY,
  actor_id text NOT NULL UNIQUE,
  full_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  college_name text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT '',
  graduation_year text NOT NULL DEFAULT '',
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  achievements jsonb NOT NULL DEFAULT '[]'::jsonb,
  github_url text NOT NULL DEFAULT '',
  linkedin_url text NOT NULL DEFAULT '',
  portfolio_url text NOT NULL DEFAULT '',
  avatar_url text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_two_factor (
  id serial PRIMARY KEY,
  actor_id text NOT NULL UNIQUE,
  actor_email text NOT NULL DEFAULT '',
  totp_secret_encrypted text NOT NULL,
  recovery_codes_hash jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_enabled boolean NOT NULL DEFAULT false,
  last_used_step integer,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.two_factor_verifications (
  id serial PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  actor_id text NOT NULL,
  scope text NOT NULL DEFAULT 'sensitive_read',
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  ip_address text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_2fa_verifications_actor_expires
  ON public.two_factor_verifications (actor_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id serial PRIMARY KEY,
  actor_id text NOT NULL DEFAULT 'anonymous',
  actor_email text NOT NULL DEFAULT '',
  actor_role text NOT NULL DEFAULT 'anonymous',
  action text NOT NULL,
  resource_type text NOT NULL DEFAULT '',
  resource_id text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'SUCCESS',
  reason text NOT NULL DEFAULT '',
  ip_address text NOT NULL DEFAULT '',
  user_agent text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs (action);

-- 3. Enable Row Level Security (RLS) on all sensitive tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linkedin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.showcase_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.showcase_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_two_factor ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.two_factor_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 4. RLS Policies for owner-scoped tables (when accessed via Supabase client)
DROP POLICY IF EXISTS "profiles_self_select" ON public.profiles;
CREATE POLICY "profiles_self_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid()::text = uid);

DROP POLICY IF EXISTS "profiles_self_update" ON public.profiles;
CREATE POLICY "profiles_self_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid()::text = uid)
  WITH CHECK (auth.uid()::text = uid);

DROP POLICY IF EXISTS "student_profiles_self_all" ON public.student_profiles;
CREATE POLICY "student_profiles_self_all" ON public.student_profiles
  FOR ALL TO authenticated
  USING (auth.uid()::text = actor_id)
  WITH CHECK (auth.uid()::text = actor_id);

DROP POLICY IF EXISTS "customer_projects_self_select" ON public.customer_projects;
CREATE POLICY "customer_projects_self_select" ON public.customer_projects
  FOR SELECT TO authenticated
  USING (auth.uid()::text = linkedin_sub);

DROP POLICY IF EXISTS "customer_orders_self_select" ON public.customer_orders;
CREATE POLICY "customer_orders_self_select" ON public.customer_orders
  FOR SELECT TO authenticated
  USING (auth.uid()::text = linkedin_sub);

DROP POLICY IF EXISTS "customer_notifications_self_select" ON public.customer_notifications;
CREATE POLICY "customer_notifications_self_select" ON public.customer_notifications
  FOR SELECT TO authenticated
  USING (auth.uid()::text = linkedin_sub);

-- 5. Showcase RLS: public/anon can only read approved public/featured rows; owners can read their own
DROP POLICY IF EXISTS "showcase_public_approved_read" ON public.showcase_projects;
CREATE POLICY "showcase_public_approved_read" ON public.showcase_projects
  FOR SELECT TO anon, authenticated
  USING (
    (
      upper(coalesce(approval_status, '')) IN ('APPROVED', 'PUBLISHED')
      OR lower(coalesce(moderation_status, '')) IN ('approved', 'published')
    )
    AND lower(coalesce(visibility, 'public')) IN ('public', 'featured')
  );

DROP POLICY IF EXISTS "showcase_owner_read" ON public.showcase_projects;
CREATE POLICY "showcase_owner_read" ON public.showcase_projects
  FOR SELECT TO authenticated
  USING (auth.uid()::text = creator_user_id OR auth.uid()::text = author_sub);

-- Safe public view exposing ONLY approved non-PII columns
CREATE OR REPLACE VIEW public.public_showcase_projects AS
SELECT
  id,
  submission_code,
  slug,
  title,
  category,
  technologies_used,
  CASE WHEN is_anonymous THEN 'Anonymous Builder' ELSE display_name END AS display_name,
  is_anonymous,
  institution_name,
  college_name,
  CASE WHEN is_anonymous THEN '' ELSE linkedin_url END AS linkedin_url,
  github_url,
  demo_url,
  summary,
  screenshots,
  project_image_url,
  CASE WHEN is_anonymous THEN '' ELSE creator_profile_image_url END AS creator_profile_image_url,
  visibility,
  public_fields,
  view_count,
  published_at,
  created_at
FROM public.showcase_projects
WHERE (
  upper(coalesce(approval_status, '')) IN ('APPROVED', 'PUBLISHED')
  OR lower(coalesce(moderation_status, '')) IN ('approved', 'published')
)
AND lower(coalesce(visibility, 'public')) IN ('public', 'featured');

GRANT SELECT ON public.public_showcase_projects TO anon, authenticated;

-- Restrict direct column-level SELECT of PII columns on showcase_projects from anon/authenticated
REVOKE SELECT (contact_email, contact_number, documentation_files, admin_notes, rejection_reason, author_sub, creator_user_id)
  ON public.showcase_projects FROM anon, authenticated;

-- 6. Storage bucket RLS policies (public media read only; private docs remain denied by default RLS)
-- IMPORTANT: bucket_id must match SUPABASE_STORAGE_BUCKET used by the app (default: idea-images).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    EXECUTE 'DROP POLICY IF EXISTS "ideabridge_public_media_read" ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS "ideabridge_deny_private_docs_public_read" ON storage.objects';

    -- Allow public/anon read ONLY for explicitly public media folders in the app bucket.
    -- Private folders (documents/private-documents/private/...) are not granted any SELECT policy.
    EXECUTE $pol$
      CREATE POLICY "ideabridge_public_media_read" ON storage.objects
      FOR SELECT TO anon, authenticated
      USING (
        bucket_id = 'idea-images'
        AND (storage.foldername(name))[1] IN (
          'images', 'public', 'showcase', 'community', 'videos',
          'avatars', 'services', 'opportunities', 'portfolio', 'thumbnails'
        )
      )
    $pol$;
  END IF;
END $$;

-- 7. Email OTP challenges (admin email OTP / second-factor email verification)
CREATE TABLE IF NOT EXISTS public.email_otp_challenges (
  id serial PRIMARY KEY,
  actor_id text NOT NULL,
  email text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_email_otp_actor_created ON public.email_otp_challenges(actor_id, created_at DESC);
ALTER TABLE public.email_otp_challenges ENABLE ROW LEVEL SECURITY;
