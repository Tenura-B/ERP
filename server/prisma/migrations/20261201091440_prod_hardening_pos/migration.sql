-- AlterTable
ALTER TABLE `CreditNote` MODIFY `amount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `Customer` ADD COLUMN `active` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `creditBalance` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `creditLimit` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `outstandingBalance` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `customDiscountPct` DECIMAL(5, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `CustomerPayment` ADD COLUMN `status` VARCHAR(191) NOT NULL DEFAULT 'Posted',
    MODIFY `amount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `CustomerProductPrice` MODIFY `casePrice` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `DeliveryStop` ADD COLUMN `deliveredBottles` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `plannedBottles` INTEGER NOT NULL DEFAULT 0,
    MODIFY `cashExpected` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `cashCollected` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `ExpenseRecord` MODIFY `amount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `InventoryBatch` MODIFY `unitCostPerBottle` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `PaymentAllocation` MODIFY `amount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `Product` MODIFY `purchasePricePerBottle` DECIMAL(14, 2) NOT NULL,
    MODIFY `sellingPricePerBottle` DECIMAL(14, 2) NOT NULL,
    MODIFY `wholesalePricePerCase` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `PurchaseOrder` MODIFY `totalAmount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `PurchaseOrderItem` MODIFY `costPerCase` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `ReturnRecord` MODIFY `creditAmount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `SalesInvoice` ADD COLUMN `taxAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `subtotal` DECIMAL(14, 2) NOT NULL,
    MODIFY `discountAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `creditNoteAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `totalAmount` DECIMAL(14, 2) NOT NULL,
    MODIFY `paidAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `SalesInvoiceItem` MODIFY `unitPrice` DECIMAL(14, 2) NOT NULL,
    MODIFY `discountPct` DECIMAL(5, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `SalesOrder` ADD COLUMN `channel` VARCHAR(191) NOT NULL DEFAULT 'ERP',
    ADD COLUMN `taxAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `discountAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `totalAmount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `SalesOrderItem` MODIFY `unitPrice` DECIMAL(14, 2) NOT NULL,
    MODIFY `discountPct` DECIMAL(5, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `Supplier` ADD COLUMN `active` BOOLEAN NOT NULL DEFAULT true,
    MODIFY `outstandingPayable` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `SupplierInvoice` MODIFY `totalAmount` DECIMAL(14, 2) NOT NULL,
    MODIFY `paidAmount` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `SupplierPayment` MODIFY `amount` DECIMAL(14, 2) NOT NULL;

-- AlterTable
ALTER TABLE `SystemSetting` ADD COLUMN `taxRatePct` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    MODIFY `openingCashBalance` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `openingBankBalance` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `Vehicle` MODIFY `monthlyFuelCost` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `monthlyMaintenanceCost` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `DocumentSequence` (
    `prefix` VARCHAR(191) NOT NULL,
    `lastValue` INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (`prefix`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DeliveryStopItem` (
    `id` VARCHAR(191) NOT NULL,
    `stopId` VARCHAR(191) NOT NULL,
    `orderItemId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `unit` VARCHAR(191) NOT NULL,
    `plannedQty` INTEGER NOT NULL,
    `deliveredQty` INTEGER NOT NULL DEFAULT 0,

    INDEX `DeliveryStopItem_stopId_idx`(`stopId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `CreditNote_invoiceId_customerId_idx` ON `CreditNote`(`invoiceId`, `customerId`);

-- CreateIndex
CREATE INDEX `CustomerPayment_customerId_date_idx` ON `CustomerPayment`(`customerId`, `date`);

-- CreateIndex
CREATE INDEX `Delivery_dispatchDate_status_idx` ON `Delivery`(`dispatchDate`, `status`);

-- CreateIndex
CREATE INDEX `DeliveryStop_deliveryId_orderId_idx` ON `DeliveryStop`(`deliveryId`, `orderId`);

-- CreateIndex
CREATE INDEX `ExpenseRecord_date_category_idx` ON `ExpenseRecord`(`date`, `category`);

-- CreateIndex
CREATE INDEX `PaymentAllocation_paymentId_invoiceId_idx` ON `PaymentAllocation`(`paymentId`, `invoiceId`);

-- CreateIndex
CREATE INDEX `Product_brand_category_active_idx` ON `Product`(`brand`, `category`, `active`);

-- CreateIndex
CREATE INDEX `PurchaseOrder_supplierId_status_idx` ON `PurchaseOrder`(`supplierId`, `status`);

-- CreateIndex
CREATE INDEX `ReturnRecord_productId_partyId_idx` ON `ReturnRecord`(`productId`, `partyId`);

-- CreateIndex
CREATE INDEX `SalesInvoice_customerId_status_dueDate_idx` ON `SalesInvoice`(`customerId`, `status`, `dueDate`);

-- CreateIndex
CREATE INDEX `SalesOrder_customerId_status_idx` ON `SalesOrder`(`customerId`, `status`);

-- CreateIndex
CREATE INDEX `SalesOrder_orderDate_idx` ON `SalesOrder`(`orderDate`);

-- CreateIndex
CREATE INDEX `SupplierInvoice_supplierId_status_dueDate_idx` ON `SupplierInvoice`(`supplierId`, `status`, `dueDate`);

-- CreateIndex
CREATE INDEX `SupplierPayment_supplierId_supplierInvoiceId_idx` ON `SupplierPayment`(`supplierId`, `supplierInvoiceId`);

-- AddForeignKey
ALTER TABLE `DeliveryStopItem` ADD CONSTRAINT `DeliveryStopItem_stopId_fkey` FOREIGN KEY (`stopId`) REFERENCES `DeliveryStop`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DeliveryStopItem` ADD CONSTRAINT `DeliveryStopItem_orderItemId_fkey` FOREIGN KEY (`orderItemId`) REFERENCES `SalesOrderItem`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DeliveryStopItem` ADD CONSTRAINT `DeliveryStopItem_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
