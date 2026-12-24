-- Lorry returns can be recorded by value only, without a product. Existing rows are unchanged.
ALTER TABLE `ReturnRecord` MODIFY `productId` VARCHAR(191) NULL;
