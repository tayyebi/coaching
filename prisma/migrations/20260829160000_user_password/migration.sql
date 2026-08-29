-- Optional password sign-in. Null for every existing account, which keeps them on magic
-- links; a value here enables the credentials provider for that user.
ALTER TABLE "User" ADD COLUMN "passwordHash" TEXT;
