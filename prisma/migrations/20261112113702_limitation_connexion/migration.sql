-- CreateTable
CREATE TABLE "TentativeConnexion" (
    "id" SERIAL NOT NULL,
    "cle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TentativeConnexion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TentativeConnexion_cle_createdAt_idx" ON "TentativeConnexion"("cle", "createdAt");
