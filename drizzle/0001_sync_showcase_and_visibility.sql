-- Safe, idempotent migration to synchronize Supabase PostgreSQL with src/db/schema.ts
-- Preserves all existing records and never drops or deletes data.

ALTER TABLE "showcase_projects" ADD COLUMN IF NOT EXISTS "creator_user_id" text NOT NULL DEFAULT '';
ALTER TABLE "showcase_projects" ADD COLUMN IF NOT EXISTS "project_image_url" text NOT NULL DEFAULT '';
ALTER TABLE "showcase_projects" ADD COLUMN IF NOT EXISTS "creator_profile_image_url" text NOT NULL DEFAULT '';
ALTER TABLE "showcase_projects" ADD COLUMN IF NOT EXISTS "approval_status" text NOT NULL DEFAULT 'PENDING';
ALTER TABLE "showcase_projects" ADD COLUMN IF NOT EXISTS "rejection_reason" text NOT NULL DEFAULT '';
ALTER TABLE "showcase_projects" ADD COLUMN IF NOT EXISTS "visibility" text NOT NULL DEFAULT 'public';
ALTER TABLE "showcase_projects" ADD COLUMN IF NOT EXISTS "published_at" timestamp;

-- Backfill approval_status from existing moderation_status values without overwriting already-set values
UPDATE "showcase_projects"
SET "approval_status" = CASE
  WHEN lower(coalesce("moderation_status", '')) IN ('approved', 'published') THEN 'APPROVED'
  WHEN lower(coalesce("moderation_status", '')) = 'rejected' THEN 'REJECTED'
  ELSE 'PENDING'
END
WHERE "approval_status" = 'PENDING' AND lower(coalesce("moderation_status", '')) IN ('approved', 'published', 'rejected');

UPDATE "showcase_projects"
SET "published_at" = coalesce("published_at", "updated_at", "created_at", now())
WHERE "approval_status" = 'APPROVED' AND "published_at" IS NULL;

-- Sync visibility column on inquiry/booking tables
ALTER TABLE "call_bookings" ADD COLUMN IF NOT EXISTS "visibility" text NOT NULL DEFAULT 'public';
ALTER TABLE "client_inquiries" ADD COLUMN IF NOT EXISTS "visibility" text NOT NULL DEFAULT 'public';
ALTER TABLE "project_requirements" ADD COLUMN IF NOT EXISTS "visibility" text NOT NULL DEFAULT 'public';

-- Sync customer dashboard tables if missing
CREATE TABLE IF NOT EXISTS "customer_projects" (
  "id" serial PRIMARY KEY NOT NULL,
  "linkedin_sub" text NOT NULL,
  "title" text NOT NULL,
  "category" text NOT NULL,
  "status" text NOT NULL DEFAULT 'Submitted',
  "progress" integer NOT NULL DEFAULT 0,
  "milestone" text NOT NULL DEFAULT 'Initial Review',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "customer_notifications" (
  "id" serial PRIMARY KEY NOT NULL,
  "linkedin_sub" text NOT NULL,
  "title" text NOT NULL,
  "message" text NOT NULL,
  "read" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);
