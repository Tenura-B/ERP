-- Single warehouse: replace zones with a quarantine flag on batches.
ALTER TABLE `InventoryBatch` ADD COLUMN `quarantined` BOOLEAN NOT NULL DEFAULT false;
UPDATE `InventoryBatch` SET `quarantined` = true WHERE `warehouseZone` = 'Quarantine Zone';
ALTER TABLE `InventoryBatch` DROP COLUMN `warehouseZone`;
ALTER TABLE `SalesOrder` DROP COLUMN `warehouseZone`;
