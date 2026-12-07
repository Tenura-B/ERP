-- AlterTable
ALTER TABLE `VanStockItem` ADD COLUMN `openingBottles` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `carriedOutBottles` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `carryClaimed` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `ReturnRecord` ADD COLUMN `replacementBottles` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `priceDifference` DECIMAL(14, 2) NOT NULL DEFAULT 0;
