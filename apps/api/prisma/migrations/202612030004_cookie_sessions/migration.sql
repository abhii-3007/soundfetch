ALTER TABLE "Session" ADD COLUMN "previousTokenHash" CHAR(64);
CREATE UNIQUE INDEX "Session_previousTokenHash_key" ON "Session"("previousTokenHash");
CREATE INDEX "DownloadJob_sessionId_hiddenAt_createdAt_id_idx" ON "DownloadJob"("sessionId", "hiddenAt", "createdAt", "id");
