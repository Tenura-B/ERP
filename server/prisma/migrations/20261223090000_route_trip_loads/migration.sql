-- CreateTable
CREATE TABLE `RouteTripLoad` (
    `id` VARCHAR(191) NOT NULL,
    `tripId` VARCHAR(191) NOT NULL,
    `loadNumber` INTEGER NOT NULL,
    `loadedAt` VARCHAR(191) NOT NULL,
    `loadedBy` VARCHAR(191) NOT NULL,
    `requestIds` JSON NULL,
    `cancelledAt` VARCHAR(191) NULL,
    `cancelledBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `RouteTripLoad_tripId_loadNumber_idx`(`tripId`, `loadNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RouteTripLoadItem` (
    `id` VARCHAR(191) NOT NULL,
    `loadId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `batchId` VARCHAR(191) NOT NULL,
    `bottles` INTEGER NOT NULL,

    INDEX `RouteTripLoadItem_loadId_idx`(`loadId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `RouteTripLoad` ADD CONSTRAINT `RouteTripLoad_tripId_fkey` FOREIGN KEY (`tripId`) REFERENCES `RouteTrip`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RouteTripLoadItem` ADD CONSTRAINT `RouteTripLoadItem_loadId_fkey` FOREIGN KEY (`loadId`) REFERENCES `RouteTripLoad`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: everything already loaded on an existing day becomes its Trip 1.
INSERT INTO `RouteTripLoad` (`id`, `tripId`, `loadNumber`, `loadedAt`, `loadedBy`, `createdAt`)
SELECT CONCAT('ld_', t.id), t.id, 1, COALESCE(t.loadedAt, DATE_FORMAT(t.createdAt, '%Y-%m-%dT%H:%i:%s')), t.createdBy, t.createdAt
FROM `RouteTrip` t
WHERE t.status <> 'Cancelled'
  AND EXISTS (SELECT 1 FROM `VanStockItem` v WHERE v.tripId = t.id AND v.loadedBottles > v.openingBottles);

INSERT INTO `RouteTripLoadItem` (`id`, `loadId`, `productId`, `batchId`, `bottles`)
SELECT CONCAT('li_', v.id), CONCAT('ld_', v.tripId), v.productId, v.batchId, v.loadedBottles - v.openingBottles
FROM `VanStockItem` v
JOIN `RouteTripLoad` l ON l.id = CONCAT('ld_', v.tripId)
WHERE v.loadedBottles > v.openingBottles;
