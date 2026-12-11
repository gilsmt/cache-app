-- Better Auth looks up candidate owners by customer ID on subscription creation.
-- Multiple candidates are valid and resolved using Stripe metadata.
CREATE INDEX CONCURRENTLY "user_stripeCustomerId_idx"
    ON "user" ("stripeCustomerId") WHERE "stripeCustomerId" IS NOT NULL;
