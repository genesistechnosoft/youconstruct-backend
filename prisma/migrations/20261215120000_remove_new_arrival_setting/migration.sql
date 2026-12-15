-- GET /products/new-arrivals was replaced by GET /products/featured, so its
-- window setting is unused. Remove it from the admin settings list.
DELETE FROM "platform_settings" WHERE "namespace" = 'catalog' AND "key" = 'newArrivalDays';
