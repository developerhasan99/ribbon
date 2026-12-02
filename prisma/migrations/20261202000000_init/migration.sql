-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStat" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "customerId" TEXT,
    "totalShop" DECIMAL(12,2) NOT NULL,
    "subtotalShop" DECIMAL(12,2) NOT NULL,
    "discountsShop" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "presentment" TEXT NOT NULL,
    "giftSource" TEXT,
    "giftUnits" INTEGER NOT NULL DEFAULT 0,
    "giftRetailShop" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tiers" TEXT NOT NULL DEFAULT '',
    "freeShipping" BOOLEAN NOT NULL DEFAULT false,
    "shippingWaivedShop" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "OrderStat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RibbonSetting" (
    "shop" TEXT NOT NULL,
    "discountId" TEXT,
    "guardId" TEXT,
    "backfillId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RibbonSetting_pkey" PRIMARY KEY ("shop")
);

-- CreateIndex
CREATE INDEX "OrderStat_shop_createdAt_idx" ON "OrderStat"("shop", "createdAt");

-- CreateIndex
CREATE INDEX "OrderStat_shop_customerId_idx" ON "OrderStat"("shop", "customerId");

