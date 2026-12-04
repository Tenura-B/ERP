-- AlterTable
ALTER TABLE `ExpenseRecord` ADD COLUMN `tripId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `ReturnRecord` ADD COLUMN `tripId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `SalesOrder` ADD COLUMN `tripId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `RouteTrip` (
    `id` VARCHAR(191) NOT NULL,
    `tripNumber` VARCHAR(191) NOT NULL,
    `tripDate` VARCHAR(191) NOT NULL,
    `routeName` VARCHAR(191) NOT NULL,
    `vehicleId` VARCHAR(191) NOT NULL,
    `driverId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'Planned',
    `openingCash` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `cashHandedIn` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `cashVariance` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `startMileage` INTEGER NULL,
    `endMileage` INTEGER NULL,
    `loadedAt` VARCHAR(191) NULL,
    `departedAt` VARCHAR(191) NULL,
    `returnedAt` VARCHAR(191) NULL,
    `settledAt` VARCHAR(191) NULL,
    `settledBy` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `RouteTrip_tripNumber_key`(`tripNumber`),
    INDEX `RouteTrip_tripDate_status_idx`(`tripDate`, `status`),
    INDEX `RouteTrip_vehicleId_tripDate_idx`(`vehicleId`, `tripDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RouteTripRep` (
    `id` VARCHAR(191) NOT NULL,
    `tripId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `userName` VARCHAR(191) NOT NULL,

    INDEX `RouteTripRep_userId_idx`(`userId`),
    UNIQUE INDEX `RouteTripRep_tripId_userId_key`(`tripId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VanStockItem` (
    `id` VARCHAR(191) NOT NULL,
    `tripId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `batchId` VARCHAR(191) NOT NULL,
    `loadedBottles` INTEGER NOT NULL DEFAULT 0,
    `soldBottles` INTEGER NOT NULL DEFAULT 0,
    `returnGoodBottles` INTEGER NOT NULL DEFAULT 0,
    `returnDamagedBottles` INTEGER NOT NULL DEFAULT 0,
    `countedGoodBottles` INTEGER NOT NULL DEFAULT 0,
    `damagedOnVanBottles` INTEGER NOT NULL DEFAULT 0,
    `shortageBottles` INTEGER NOT NULL DEFAULT 0,
    `unitCostPerBottle` DECIMAL(14, 2) NOT NULL,

    INDEX `VanStockItem_tripId_productId_idx`(`tripId`, `productId`),
    UNIQUE INDEX `VanStockItem_tripId_batchId_key`(`tripId`, `batchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `ExpenseRecord_vehicleId_date_idx` ON `ExpenseRecord`(`vehicleId`, `date`);

-- CreateIndex
CREATE INDEX `ReturnRecord_tripId_idx` ON `ReturnRecord`(`tripId`);

-- CreateIndex
CREATE INDEX `SalesOrder_tripId_idx` ON `SalesOrder`(`tripId`);

-- AddForeignKey
ALTER TABLE `SalesOrder` ADD CONSTRAINT `SalesOrder_tripId_fkey` FOREIGN KEY (`tripId`) REFERENCES `RouteTrip`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReturnRecord` ADD CONSTRAINT `ReturnRecord_tripId_fkey` FOREIGN KEY (`tripId`) REFERENCES `RouteTrip`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ExpenseRecord` ADD CONSTRAINT `ExpenseRecord_tripId_fkey` FOREIGN KEY (`tripId`) REFERENCES `RouteTrip`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RouteTrip` ADD CONSTRAINT `RouteTrip_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RouteTrip` ADD CONSTRAINT `RouteTrip_driverId_fkey` FOREIGN KEY (`driverId`) REFERENCES `Driver`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RouteTripRep` ADD CONSTRAINT `RouteTripRep_tripId_fkey` FOREIGN KEY (`tripId`) REFERENCES `RouteTrip`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VanStockItem` ADD CONSTRAINT `VanStockItem_tripId_fkey` FOREIGN KEY (`tripId`) REFERENCES `RouteTrip`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VanStockItem` ADD CONSTRAINT `VanStockItem_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VanStockItem` ADD CONSTRAINT `VanStockItem_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `InventoryBatch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

