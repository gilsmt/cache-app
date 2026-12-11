-- Hash the already normalized value so old and new subscriptions deduplicate
-- identically. The existing unique index is rebuilt with the column.
ALTER TABLE "rss_feed"
    ALTER COLUMN "urlKey" TYPE VARCHAR(64)
        USING encode(sha256(convert_to("urlKey", 'UTF8')), 'hex'),
    ADD CONSTRAINT "rss_feed_url_key_check" CHECK ("urlKey" ~ '^[0-9a-f]{64}$');
