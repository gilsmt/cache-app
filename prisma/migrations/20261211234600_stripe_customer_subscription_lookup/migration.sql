-- A subscription update can arrive before the local Stripe subscription ID is set.
CREATE INDEX CONCURRENTLY "subscription_stripeCustomerId_idx"
    ON "subscription" ("stripeCustomerId") WHERE "stripeCustomerId" IS NOT NULL;
