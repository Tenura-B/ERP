-- AlterTable
ALTER TABLE `inventorybatch` ADD COLUMN `sellingPricePerBottle` DECIMAL(14, 2) NULL;

-- Backfill: existing batches take the product's current selling price.
UPDATE `inventorybatch` b JOIN `product` p ON p.id = b.productId SET b.sellingPricePerBottle = p.sellingPricePerBottle WHERE b.sellingPricePerBottle IS NULL;
