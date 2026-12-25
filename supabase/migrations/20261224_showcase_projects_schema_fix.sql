-- Safe/idempotent migration for showcase_projects schema drift
-- Run against Supabase/Postgres. Does not delete data.

ALTER TABLE public.showcase_projects ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public';
ALTER TABLE public.showcase_projects ADD COLUMN IF NOT EXISTS approval_status text;
ALTER TABLE public.showcase_projects ADD COLUMN IF NOT EXISTS project_image_url text;
ALTER TABLE public.showcase_projects ADD COLUMN IF NOT EXISTS creator_user_id text;
ALTER TABLE public.showcase_projects ADD COLUMN IF NOT EXISTS creator_profile_image_url text;
ALTER TABLE public.showcase_projects ADD COLUMN IF NOT EXISTS rejection_reason text;
ALTER TABLE public.showcase_projects ADD COLUMN IF NOT EXISTS published_at timestamp without time zone;

-- Backfill compatibility columns (safe, no overwrite)
UPDATE public.showcase_projects
SET approval_status = moderation_status
WHERE approval_status IS NULL;

UPDATE public.showcase_projects
SET project_image_url = NULLIF(COALESCE(screenshots->>0, ''), '')
WHERE project_image_url IS NULL;

UPDATE public.showcase_projects
SET published_at = created_at
WHERE published_at IS NULL AND moderation_status IN ('Approved', 'Published');

CREATE INDEX IF NOT EXISTS idx_showcase_projects_moderation_status ON public.showcase_projects (moderation_status);
CREATE INDEX IF NOT EXISTS idx_showcase_projects_visibility ON public.showcase_projects (visibility);
CREATE INDEX IF NOT EXISTS idx_showcase_projects_created_at ON public.showcase_projects (created_at DESC);
