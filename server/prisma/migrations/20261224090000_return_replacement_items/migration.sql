-- What the shop was given in an exchange: [{ productId, bottles }]. NULL on older returns = same product.
ALTER TABLE `ReturnRecord` ADD COLUMN `replacementItems` JSON NULL;
