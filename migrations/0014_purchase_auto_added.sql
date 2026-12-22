-- 1 when the purchase came from the "Did you go shopping?" sheet: ticked off
-- days later from what was still on the list, rather than in the shop. History
-- labels these, because the app guessed which items to offer.
ALTER TABLE purchase ADD COLUMN auto_added INTEGER NOT NULL DEFAULT 0;
