-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "JournalStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "journal_articles" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(220) NOT NULL,
    "tag" VARCHAR(60),
    "excerpt" VARCHAR(400),
    "body_markdown" TEXT,
    "body_html" TEXT,
    "cover_image" VARCHAR(255),
    "author_name" VARCHAR(120),
    "read_minutes" INTEGER,
    "status" "JournalStatus" NOT NULL DEFAULT 'DRAFT',
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "published_at" TIMESTAMP(3),
    "meta_title" VARCHAR(70),
    "meta_description" VARCHAR(180),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_articles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "journal_articles_slug_key" ON "journal_articles"("slug");
CREATE INDEX IF NOT EXISTS "journal_articles_status_featured_display_order_idx" ON "journal_articles"("status", "featured", "display_order");
CREATE INDEX IF NOT EXISTS "journal_articles_status_published_at_idx" ON "journal_articles"("status", "published_at");
