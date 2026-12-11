-- CreateTable
CREATE TABLE `Cheque` (
    `id` VARCHAR(191) NOT NULL,
    `chequeNumber` VARCHAR(191) NOT NULL,
    `bankName` VARCHAR(191) NOT NULL,
    `branch` VARCHAR(191) NOT NULL DEFAULT '',
    `chequeDate` VARCHAR(191) NOT NULL,
    `receivedDate` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `customerId` VARCHAR(191) NOT NULL,
    `paymentId` VARCHAR(191) NULL,
    `routeId` VARCHAR(191) NULL,
    `tripId` VARCHAR(191) NULL,
    `collectedBy` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'In Hand',
    `depositedDate` VARCHAR(191) NULL,
    `clearedDate` VARCHAR(191) NULL,
    `returnedDate` VARCHAR(191) NULL,
    `returnReason` TEXT NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Cheque_paymentId_key`(`paymentId`),
    INDEX `Cheque_status_chequeDate_idx`(`status`, `chequeDate`),
    INDEX `Cheque_customerId_idx`(`customerId`),
    INDEX `Cheque_routeId_idx`(`routeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Cheque` ADD CONSTRAINT `Cheque_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
