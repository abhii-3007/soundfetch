ALTER TYPE "JobStatus" ADD VALUE 'VALIDATING';
ALTER TYPE "JobStatus" ADD VALUE 'UPLOADING';
ALTER TYPE "JobStatus" ADD VALUE 'READY';
ALTER TYPE "JobStatus" ADD VALUE 'EXPIRED';

ALTER TABLE "DownloadJob"
  ADD COLUMN "requestedTrack" VARCHAR(128),
  ADD COLUMN "bitrate" INTEGER,
  ADD COLUMN "confirmed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "progress" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "bytes" INTEGER,
  ADD COLUMN "expiresAt" TIMESTAMP(3),
  ADD COLUMN "runToken" UUID,
  ADD COLUMN "deadLetteredAt" TIMESTAMP(3),
  ADD COLUMN "hiddenAt" TIMESTAMP(3);

CREATE INDEX "DownloadJob_status_expiresAt_idx" ON "DownloadJob" ("status", "expiresAt");
