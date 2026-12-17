ALTER TABLE "Trip" ADD COLUMN "returnQrToken" TEXT;
CREATE UNIQUE INDEX "Trip_returnQrToken_key" ON "Trip"("returnQrToken");
