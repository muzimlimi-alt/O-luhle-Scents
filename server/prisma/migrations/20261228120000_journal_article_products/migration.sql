-- CreateTable
CREATE TABLE "journal_article_products" (
    "article_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "journal_article_products_pkey" PRIMARY KEY ("article_id","product_id")
);

-- CreateIndex
CREATE INDEX "journal_article_products_product_id_idx" ON "journal_article_products"("product_id");

-- AddForeignKey
ALTER TABLE "journal_article_products" ADD CONSTRAINT "journal_article_products_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "journal_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_article_products" ADD CONSTRAINT "journal_article_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

