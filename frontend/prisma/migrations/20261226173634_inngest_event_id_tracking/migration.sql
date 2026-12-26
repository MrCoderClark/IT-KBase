/*
  Warnings:

  - Added the required column `updatedAt` to the `IngestionJob` table without a default value. This is not possible if the table is not empty.

*/
-- DropIndex
DROP INDEX "Snippet_searchVector_idx";

-- AlterTable
ALTER TABLE "IngestionJob" ADD COLUMN     "lastInngestEventId" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "Video" ADD COLUMN     "lastInngestEventId" TEXT;
