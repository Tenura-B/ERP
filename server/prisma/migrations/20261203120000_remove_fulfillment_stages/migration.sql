-- Fulfillment-stage tracking removed: fold legacy statuses into the simplified flow.
UPDATE `SalesOrder` SET `status` = 'Confirmed'
  WHERE `status` IN ('Processing', 'Picking & Packing', 'Ready for Dispatch');
UPDATE `SalesOrder` SET `status` = 'Partially Delivered'
  WHERE `status` = 'Partially Fulfilled';

-- "Pending Confirmation" merged into Draft (simplified order flow).
UPDATE `SalesOrder` SET `status` = 'Draft'
  WHERE `status` = 'Pending Confirmation';
