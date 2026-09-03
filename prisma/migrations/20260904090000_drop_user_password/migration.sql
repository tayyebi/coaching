-- Password sign-in is gone: the only ways in are the magic link (printed to the server log
-- as well as emailed) and Google. Dropping the column removes the last place a credential
-- could be stored.
ALTER TABLE "User" DROP COLUMN IF EXISTS "passwordHash";
