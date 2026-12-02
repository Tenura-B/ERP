export type ProductCategory = string;

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  brand: string;
  category: ProductCategory;
  variant: string;
  bottlesPerCase: number;
  purchasePricePerBottle: number;
  sellingPricePerBottle: number;
  wholesalePricePerCase: number;
  lowStockThresholdCases: number;
  brandColor: string;
  active: boolean;
  customerPrices?: Record<string, number>;
}

export type WarehouseZone =
  | "Chilled Beverage Bay"
  | "Ambient High-Bay"
  | "Water & Juice Rack"
  | "Quarantine Zone";

export interface InventoryBatch {
  id: string;
  productId: string;
  batchNumber: string;
  expiryDate: string;
  receivedDate: string;
  warehouseZone: WarehouseZone;
  onHandBottles: number;
  reservedBottles: number;
  damagedBottles: number;
  unitCostPerBottle: number;
}

export type StockMovementType =
  | "PURCHASE_RECEIPT"
  | "ORDER_RESERVATION"
  | "RESERVATION_RELEASE"
  | "DISPATCH_ISSUE"
  | "ADJUSTMENT"
  | "DAMAGED_WRITEOFF"
  | "EXPIRED_WRITEOFF"
  | "RETURN_RESTOCK"
  | "SUPPLIER_RETURN";

export interface StockMovement {
  id: string;
  timestamp: string;
  productId: string;
  batchId?: string;
  type: StockMovementType;
  quantityBottles: number;
  reference: string;
  note: string;
  performedBy: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  category: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  paymentTerms: "Cash" | "Net 15" | "Net 30";
  outstandingPayable: number;
  active?: boolean;
}

export interface PurchaseOrderItem {
  productId: string;
  casesOrdered: number;
  casesReceived: number;
  costPerCase: number;
}

export type PurchaseOrderStatus =
  | "Draft"
  | "Ordered"
  | "Partially Received"
  | "Received"
  | "Cancelled";

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  orderDate: string;
  expectedDate: string;
  status: PurchaseOrderStatus;
  items: PurchaseOrderItem[];
  totalAmount: number;
  notes?: string;
}

export interface GoodsReceivedNote {
  id: string;
  grnNumber: string;
  poId: string;
  supplierId: string;
  receivedDate: string;
  receivedBy: string;
  items: {
    productId: string;
    batchNumber: string;
    expiryDate: string;
    casesReceived: number;
  }[];
}

export interface SupplierInvoice {
  id: string;
  invoiceNumber: string;
  supplierId: string;
  poId: string;
  issueDate: string;
  dueDate: string;
  totalAmount: number;
  paidAmount: number;
  status: "Paid" | "Partially Paid" | "Unpaid" | "Overdue";
}

export type CustomerCategory =
  | "Supermarket"
  | "Grocery Shop"
  | "Hotel"
  | "Restaurant"
  | "Wholesaler"
  | "Walk-In Retail";

export interface Customer {
  id: string;
  code: string;
  name: string;
  category: CustomerCategory;
  contactPerson: string;
  phone: string;
  email: string;
  billingAddress: string;
  deliveryAddress: string;
  paymentTerms: "Cash" | "Net 7" | "Net 15" | "Net 30";
  creditLimit: number;
  outstandingBalance: number;
  creditBalance?: number;
  customDiscountPct: number;
  active?: boolean;
}

export interface OrderLineItem {
  id?: string;
  productId: string;
  unit: "Case" | "Bottle";
  quantity: number;
  deliveredQty: number;
  unitPrice: number;
  discountPct: number;
}

export type SalesOrderStatus =
  | "Quotation"
  | "Pending Approval"
  | "Confirmed"
  | "Picking & Packing"
  | "Partially Delivered"
  | "Dispatched"
  | "Delivered"
  | "Cancelled";

export interface SalesOrder {
  id: string;
  orderNumber: string;
  orderType: "Quotation" | "Sales Order";
  channel?: string;
  customerId: string;
  orderDate: string;
  deliveryDate: string;
  paymentType: "Cash" | "Credit";
  status: SalesOrderStatus;
  items: OrderLineItem[];
  discountAmount: number;
  taxAmount?: number;
  totalAmount: number;
  invoiceId?: string;
  stockReserved: boolean;
  stockDeducted: boolean;
  notes?: string;
}

export type InvoiceStatus =
  | "Paid"
  | "Partially Paid"
  | "Unpaid"
  | "Overdue"
  | "Voided";

export interface SalesInvoice {
  id: string;
  invoiceNumber: string;
  orderId: string;
  customerId: string;
  issueDate: string;
  dueDate: string;
  subtotal: number;
  discountAmount: number;
  taxAmount?: number;
  creditNoteAmount: number;
  totalAmount: number;
  paidAmount: number;
  status: InvoiceStatus;
  items: OrderLineItem[];
}

export interface CreditNote {
  id: string;
  creditNoteNumber: string;
  invoiceId: string;
  customerId: string;
  date: string;
  reason: string;
  amount: number;
}

export type PaymentMethod = "Cash" | "Bank Transfer" | "Cheque" | "Card";

export interface CustomerPayment {
  id: string;
  receiptNumber: string;
  customerId: string;
  date: string;
  method: PaymentMethod;
  amount: number;
  status?: "Posted" | "Reversed";
  allocations: { invoiceId: string; amount: number }[];
  collectedBy: string;
  reference?: string;
}

export interface SupplierPayment {
  id: string;
  paymentNumber: string;
  supplierId: string;
  supplierInvoiceId: string;
  date: string;
  method: PaymentMethod;
  amount: number;
  reference?: string;
}

export interface Vehicle {
  id: string;
  registrationNumber: string;
  model: string;
  type: "Box Truck" | "Refrigerated Van" | "Distribution Lorry";
  capacityCases: number;
  driverId: string;
  status: "Operational" | "On Route" | "In Maintenance";
  lastServiceDate: string;
  nextServiceDate: string;
  mileageKm: number;
  monthlyFuelCost: number;
  monthlyMaintenanceCost: number;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  licenseNumber: string;
  vehicleId: string;
  status: "Available" | "On Route" | "Off Duty";
}

export interface DeliveryStopItem {
  id: string;
  orderItemId: string;
  productId: string;
  unit: "Case" | "Bottle";
  plannedQty: number;
  deliveredQty: number;
}

export interface DeliveryStop {
  id: string;
  orderId: string;
  invoiceId?: string;
  customerId: string;
  plannedCases: number;
  deliveredCases: number;
  plannedBottles?: number;
  deliveredBottles?: number;
  status: "Pending" | "Delivered" | "Partial" | "Failed";
  cashExpected: number;
  cashCollected: number;
  cashReconciled: boolean;
  podSignedBy?: string;
  failureReason?: string;
  items?: DeliveryStopItem[];
}

export interface Delivery {
  id: string;
  deliveryNumber: string;
  routeName: string;
  dispatchDate: string;
  vehicleId: string;
  driverId: string;
  status:
    | "Pending Dispatch"
    | "Loading"
    | "In Transit"
    | "Completed"
    | "Partially Completed";
  stops: DeliveryStop[];
}

export interface ReturnRecord {
  id: string;
  returnNumber: string;
  kind: "Customer Return" | "Supplier Return";
  partyId: string;
  referenceNumber: string;
  date: string;
  productId: string;
  batchId?: string;
  unit: "Case" | "Bottle";
  quantity: number;
  condition: "Good" | "Damaged" | "Expired";
  resolution:
    | "Pending Review"
    | "Restocked"
    | "Quarantined"
    | "Written Off"
    | "Returned to Supplier";
  creditAmount: number;
  notes?: string;
}

export type ExpenseCategory =
  | "Fuel"
  | "Vehicle Maintenance"
  | "Employee Salaries"
  | "Warehouse"
  | "Rent & Utilities"
  | "General Operating";

export interface ExpenseRecord {
  id: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  paidTo: string;
  vehicleId?: string;
  paymentMethod: PaymentMethod;
}

export type UserRole = string;

export interface ErpRoleDefinition {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SystemUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: "Active" | "Inactive" | "Pending";
  lastLogin: string;
  mustChangePassword?: boolean;
  permissions: string[];
}

export interface UserInvite {
  id: string;
  email: string;
  role: UserRole;
  code: string;
  expiresAt: string;
  usedAt: string | null;
  invitedById?: string | null;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  userName: string;
  role: UserRole;
  module: string;
  action: string;
  details: string;
}

export interface SystemSettings {
  companyName: string;
  currency: string;
  warehouseName: string;
  warehouseAddress: string;
  taxId: string;
  taxRatePct?: number;
  defaultCreditTermDays: number;
  fefoEnabled: boolean;
  blockOverCreditLimit: boolean;
  lowStockAlertsEnabled: boolean;
  openingCashBalance: number;
  openingBankBalance: number;
}

export interface ErpState {
  products: Product[];
  batches: InventoryBatch[];
  movements: StockMovement[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  grns: GoodsReceivedNote[];
  supplierInvoices: SupplierInvoice[];
  customers: Customer[];
  orders: SalesOrder[];
  invoices: SalesInvoice[];
  creditNotes: CreditNote[];
  customerPayments: CustomerPayment[];
  supplierPayments: SupplierPayment[];
  vehicles: Vehicle[];
  drivers: Driver[];
  deliveries: Delivery[];
  returns: ReturnRecord[];
  expenses: ExpenseRecord[];
  users: SystemUser[];
  roles: ErpRoleDefinition[];
  invites: UserInvite[];
  activityLogs: ActivityLog[];
  settings: SystemSettings;
  activeUserId: string;
}
