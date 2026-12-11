-- CreateTable
CREATE TABLE `RoutePlan` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `color` VARCHAR(191) NOT NULL DEFAULT '#163b6b',
    `dayOfWeek` VARCHAR(191) NOT NULL DEFAULT '',
    `vehicleId` VARCHAR(191) NULL,
    `repName` VARCHAR(191) NOT NULL DEFAULT '',
    `notes` TEXT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `RoutePlan_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `Customer` ADD COLUMN `routeId` VARCHAR(191) NULL,
    ADD COLUMN `stopOrder` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `latitude` DOUBLE NULL,
    ADD COLUMN `longitude` DOUBLE NULL;

-- CreateIndex
CREATE INDEX `Customer_routeId_stopOrder_idx` ON `Customer`(`routeId`, `stopOrder`);

-- AddForeignKey
ALTER TABLE `Customer` ADD CONSTRAINT `Customer_routeId_fkey` FOREIGN KEY (`routeId`) REFERENCES `RoutePlan`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
