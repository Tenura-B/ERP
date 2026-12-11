-- AlterTable
ALTER TABLE `SalesOrder` ADD COLUMN `routeId` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `SalesOrder_routeId_orderDate_idx` ON `SalesOrder`(`routeId`, `orderDate`);
