-- AlterTable
ALTER TABLE `CustomerPayment`
    ADD COLUMN `idempotencyKey` VARCHAR(191) NULL,
    ADD COLUMN `reversalReason` TEXT NULL,
    ADD COLUMN `reversedAt` DATETIME(3) NULL,
    ADD COLUMN `reversedBy` VARCHAR(191) NULL,
    ADD COLUMN `type` VARCHAR(191) NOT NULL DEFAULT 'Payment';

-- AlterTable
ALTER TABLE `Delivery`
    ADD COLUMN `actualDeliveryDate` VARCHAR(191) NULL,
    ADD COLUMN `expectedDeliveryDate` VARCHAR(191) NULL,
    ADD COLUMN `notes` TEXT NULL,
    ADD COLUMN `warehouseName` VARCHAR(191) NOT NULL DEFAULT 'Central Distribution Warehouse';

-- AlterTable
ALTER TABLE `DeliveryStop`
    ADD COLUMN `deliveredAt` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Product`
    ADD COLUMN `bottlesPerCarton` INTEGER NOT NULL DEFAULT 12,
    ADD COLUMN `bottlesPerPack` INTEGER NOT NULL DEFAULT 6,
    ADD COLUMN `cartonPrice` DECIMAL(14, 2) NULL,
    ADD COLUMN `packPrice` DECIMAL(14, 2) NULL;

-- AlterTable
ALTER TABLE `ReturnRecord`
    ADD COLUMN `creditNoteId` VARCHAR(191) NULL,
    ADD COLUMN `reason` TEXT NULL,
    ADD COLUMN `refundAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `restockable` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `SalesInvoice`
    ADD COLUMN `customerBillingAddressSnapshot` VARCHAR(191) NULL,
    ADD COLUMN `customerNameSnapshot` VARCHAR(191) NULL,
    ADD COLUMN `customerPhoneSnapshot` VARCHAR(191) NULL,
    ADD COLUMN `deliveryCharge` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `idempotencyKey` VARCHAR(191) NULL,
    ADD COLUMN `notes` TEXT NULL,
    ADD COLUMN `salesRepName` VARCHAR(191) NULL,
    ADD COLUMN `warehouseName` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `SalesInvoiceItem`
    ADD COLUMN `bottlesPerUnit` INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN `productNameSnapshot` VARCHAR(191) NULL,
    ADD COLUMN `productSkuSnapshot` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `SalesOrder`
    ADD COLUMN `advancePaymentAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `billingAddressSnapshot` VARCHAR(191) NULL,
    ADD COLUMN `deliveryAddressSnapshot` VARCHAR(191) NULL,
    ADD COLUMN `deliveryCharge` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `idempotencyKey` VARCHAR(191) NULL,
    ADD COLUMN `internalNotes` TEXT NULL,
    ADD COLUMN `orderDiscountType` VARCHAR(191) NULL,
    ADD COLUMN `orderDiscountValue` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `salesRepId` VARCHAR(191) NULL,
    ADD COLUMN `salesRepName` VARCHAR(191) NULL,
    ADD COLUMN `warehouseName` VARCHAR(191) NOT NULL DEFAULT 'Central Distribution Warehouse',
    ADD COLUMN `warehouseZone` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `SalesOrderItem`
    ADD COLUMN `bottlesPerUnit` INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN `lineTaxAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `lineTotal` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `OrderStatusHistory` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `fromStatus` VARCHAR(191) NULL,
    `toStatus` VARCHAR(191) NOT NULL,
    `changedBy` VARCHAR(191) NOT NULL,
    `reason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `OrderStatusHistory_orderId_createdAt_idx`(`orderId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `CustomerPayment_idempotencyKey_key` ON `CustomerPayment`(`idempotencyKey`);

-- CreateIndex
CREATE UNIQUE INDEX `SalesInvoice_idempotencyKey_key` ON `SalesInvoice`(`idempotencyKey`);

-- CreateIndex
CREATE UNIQUE INDEX `SalesOrder_idempotencyKey_key` ON `SalesOrder`(`idempotencyKey`);

-- CreateIndex
CREATE INDEX `SalesOrder_status_orderDate_idx` ON `SalesOrder`(`status`, `orderDate`);

-- AddForeignKey
ALTER TABLE `OrderStatusHistory` ADD CONSTRAINT `OrderStatusHistory_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `SalesOrder`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
