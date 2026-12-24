export type ProductCategory = string;

export type PackagingUnit = "Case" | "Carton" | "Pack" | "Bottle";

export interface Product {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  brand: string;
  category: ProductCategory;
  variant: string;
  bottlesPerPack?: number;
  bottlesPerCarton?: number;
  bottlesPerCase: number;
  purchasePricePerBottle: number;
  sellingPricePerBottle: number;
  packPrice?: number | null;
  cartonPrice?: number | null;
  wholesalePricePerCase: number;
  lowStockThresholdCases: number;
  brandColor: string;
  active: boolean;
  customerPrices?: Record<string, number>;
}

export interface InventoryBatch {
  id: string;
  productId: string;
  batchNumber: string;
  expiryDate: string;
  receivedDate: string;
  quarantined: boolean;
  onHandBottles: number;
  reservedBottles: number;
  damagedBottles: number;
  unitCostPerBottle: number;
  /** Selling price per bottle when the batch was received. */
  sellingPricePerBottle?: number | null;
}

export type StockMovementType =
  | "PURCHASE_RECEIPT"
  | "ORDER_RESERVATION"
  | "RESERVATION_RELEASE"
  | "DISPATCH_ISSUE"
  | "ADJUSTMENT"
  | "DAMAGED_WRITEOFF"
  | "EXPIRED_WRITEOFF"
  | "MANUAL_DEDUCTION"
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
  paymentTerms: string;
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
  paymentTerms: string;
  creditLimit: number;
  outstandingBalance: number;
  creditBalance?: number;
  customDiscountPct: number;
  active?: boolean;
  routeId?: string | null;
  stopOrder?: number;
  latitude?: number | null;
  longitude?: number | null;
}

export type ChequeStatus = "In Hand" | "Deposited" | "Cleared" | "Returned";

export interface Cheque {
  id: string;
  chequeNumber: string;
  bankName: string;
  branch: string;
  chequeDate: string;
  receivedDate: string;
  amount: number;
  customerId: string;
  paymentId: string | null;
  routeId: string | null;
  tripId: string | null;
  collectedBy: string;
  status: ChequeStatus;
  depositedDate: string | null;
  clearedDate: string | null;
  returnedDate: string | null;
  returnReason: string | null;
  notes: string | null;
}

export interface RoutePlan {
  id: string;
  name: string;
  fromPlace?: string;
  toPlace?: string;
  color: string;
  dayOfWeek: string;
  vehicleId: string | null;
  repName: string;
  notes: string | null;
  active: boolean;
}

export interface OrderLineItem {
  id?: string;
  productId: string;
  productNameSnapshot?: string | null;
  productSkuSnapshot?: string | null;
  unit: PackagingUnit;
  bottlesPerUnit?: number;
  quantity: number;
  deliveredQty: number;
  unitPrice: number;
  discountPct: number;
  lineTaxAmount?: number;
  lineTotal?: number;
}

export type SalesOrderStatus =
  | "Draft"
  | "Quotation"
  | "Pending Approval"
  | "Pending Confirmation"
  | "Confirmed"
  | "Partially Delivered"
  | "Dispatched"
  | "Delivered"
  | "Completed"
  | "On Hold"
  | "Cancelled"
  | "Rejected";

export interface OrderStatusHistoryEntry {
  id: string;
  orderId: string;
  fromStatus: string | null;
  toStatus: string;
  changedBy: string;
  reason?: string | null;
  createdAt: string;
}

export interface SalesOrder {
  id: string;
  orderNumber: string;
  /** Lorry Load = POS load request (LRY-); Route Credit = outlet credit / exchange price bill (RCR-). */
  orderType: "Quotation" | "Sales Order" | "Lorry Load" | "Route Credit";
  channel?: string;
  tripId?: string | null;
  routeId?: string | null;
  customerId: string;
  orderDate: string;
  deliveryDate: string;
  paymentType: "Cash" | "Credit";
  status: SalesOrderStatus;
  warehouseName?: string;
  salesRepId?: string | null;
  salesRepName?: string | null;
  orderDiscountType?: "percent" | "amount" | null;
  orderDiscountValue?: number;
  deliveryCharge?: number;
  advancePaymentAmount?: number;
  items: OrderLineItem[];
  discountAmount: number;
  taxAmount?: number;
  totalAmount: number;
  invoiceId?: string;
  stockReserved: boolean;
  stockDeducted: boolean;
  notes?: string;
  internalNotes?: string | null;
  billingAddressSnapshot?: string | null;
  deliveryAddressSnapshot?: string | null;
  statusHistory?: OrderStatusHistoryEntry[];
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
  deliveryCharge?: number;
  creditNoteAmount: number;
  totalAmount: number;
  paidAmount: number;
  status: InvoiceStatus;
  customerNameSnapshot?: string | null;
  customerBillingAddressSnapshot?: string | null;
  customerPhoneSnapshot?: string | null;
  warehouseName?: string | null;
  salesRepName?: string | null;
  notes?: string | null;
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

export type PaymentMethod =
  | "Cash"
  | "Bank Transfer"
  | "Cheque"
  | "Card"
  | "Online Payment"
  | "Customer Credit";

export interface CustomerPayment {
  id: string;
  receiptNumber: string;
  customerId: string;
  date: string;
  method: PaymentMethod;
  type?: "Payment" | "Refund";
  amount: number;
  status?: "Posted" | "Reversed";
  allocations: { invoiceId: string; amount: number }[];
  collectedBy: string;
  reference?: string;
  reversalReason?: string | null;
  reversedBy?: string | null;
  reversedAt?: string | null;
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
  unit: PackagingUnit;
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
  deliveredAt?: string | null;
  failureReason?: string;
  items?: DeliveryStopItem[];
}

export interface Delivery {
  id: string;
  deliveryNumber: string;
  routeName: string;
  warehouseName?: string;
  dispatchDate: string;
  expectedDeliveryDate?: string | null;
  actualDeliveryDate?: string | null;
  vehicleId: string;
  driverId: string;
  status:
    | "Pending Dispatch"
    | "Loading"
    | "In Transit"
    | "Completed"
    | "Partially Completed";
  notes?: string | null;
  stops: DeliveryStop[];
}

export interface ReturnRecord {
  id: string;
  returnNumber: string;
  kind: "Customer Return" | "Supplier Return";
  partyId: string;
  referenceNumber: string;
  date: string;
  /** Null = lorry return recorded by value only. */
  productId: string | null;
  batchId?: string;
  unit: PackagingUnit;
  quantity: number;
  condition: "Good" | "Sellable" | "Damaged" | "Expired" | "Opened" | "Not Recorded";
  tripId?: string | null;
  reason?: string | null;
  restockable?: boolean;
  resolution:
    | "Pending Review"
    | "Restocked"
    | "Quarantined"
    | "Written Off"
    | "Returned to Supplier";
  creditAmount: number;
  refundAmount?: number;
  /** Free replacement bottles handed to the shop (lorry exchange). */
  replacementBottles?: number;
  /** What was given in the exchange; empty on older records (same product). */
  replacementItems?: { productId: string; bottles: number }[] | null;
  priceDifference?: number;
  /** How the shop settled the price difference on an exchange. */
  priceDiffPaid?: "Cash" | "Credit" | null;
  creditNoteId?: string | null;
  notes?: string;
}

export type ExpenseCategory =
  | "Fuel"
  | "Vehicle Maintenance"
  | "Driver & Rep Allowance"
  | "Tolls & Parking"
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
  tripId?: string | null;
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
  /** Admin-defined payment terms (name + due days). */
  paymentTerms?: { label: string; days: number }[];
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
  salesReps?: { id: string; name: string; role: string }[];
  routeTrips?: RouteTrip[];
  routePlans?: RoutePlan[];
  cheques?: Cheque[];
}

// ─── Van sales / route trips ────────────────────────────────────────────────

export type RouteTripStatus =
  | "Planned"
  | "Loaded"
  | "On Route"
  | "Returned"
  | "Settled"
  | "Cancelled";

export interface VanStockItem {
  id: string;
  tripId: string;
  productId: string;
  batchId: string;
  loadedBottles: number;
  soldBottles: number;
  returnGoodBottles: number;
  returnDamagedBottles: number;
  openingBottles?: number;
  carriedOutBottles?: number;
  carryClaimed?: boolean;
  countedGoodBottles: number;
  damagedOnVanBottles: number;
  shortageBottles: number;
  unitCostPerBottle: number;
}

export interface RouteTripSummary {
  salesCount: number;
  sales: number;
  /** How the sales were paid: cash + credit + cheque + other = sales. */
  cashSales: number;
  creditSales: number;
  chequeSales: number;
  /** Bank transfer or card. */
  otherSales: number;
  returns: number;
  cashRefunds: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  /** Expenses on this trip by type (Fuel, Maintenance, ...). */
  expenseBreakdown?: Record<string, number>;
  stockLoss: number;
  netProfit: number;
  expectedCash: number;
}

export interface TripDaySheet {
  saleGross: number;
  discountTotal: number;
  saleNet: number;
  saleInvoiceNumber: string | null;
  openingCash: number;
  creditGiven: number;
  saleCheques: number;
  collectedCash: number;
  collectedCheques: number;
  cashExpenses: number;
  cashRefunds: number;
  /** Exchange price differences collected in cash. */
  exchangeCash?: number;
  expectedCash: number;
  countedCash: number;
  variance: number;
  denominations: Record<string, number> | null;
  discounts: { customerId?: string; outletName?: string; amount: number; note?: string }[];
  outletSales: { customerName: string; method: string; amount: number; invoiceNumber: string; chequeNumber?: string }[];
  collections: { customerName: string; method: string; amount: number; chequeNumber?: string }[];
  expenses?: { category: string; description: string; paidTo: string; method: string; amount: number }[];
  returns?: { returnNumber: string; customerName: string; productName: string; quantity: number; unit: string; condition: string; refund: number; credit: number; replacedBottles?: number; priceDifference?: number; priceDiffPaid?: "Cash" | "Credit" | null }[];
  varianceReason?: string | null;
  varianceNote?: string | null;
  shortageChargedTo?: "Driver" | "Company" | null;
  approvedBy?: string | null;
}

/** One run of the lorry within a day: Trip 1, Trip 2, ... Locked once loaded. */
export interface RouteTripLoad {
  id: string;
  loadNumber: number;
  loadedAt: string;
  loadedBy: string;
  items: { productId: string; bottles: number }[];
}

export interface RouteTrip {
  id: string;
  tripNumber: string;
  tripDate: string;
  routeName: string;
  vehicleId: string;
  vehicleRegistration: string;
  vehicleCapacityCases: number;
  driverId: string;
  driverName: string;
  status: RouteTripStatus;
  openingCash: number;
  cashHandedIn: number;
  cashVariance: number;
  /** End-of-day balance sheet saved at settlement (null for trips settled before it existed). */
  daySheet?: TripDaySheet | null;
  startMileage: number | null;
  endMileage: number | null;
  loadedAt: string | null;
  departedAt: string | null;
  returnedAt: string | null;
  settledAt: string | null;
  settledBy: string | null;
  notes: string | null;
  createdBy: string;
  reps: { userId: string; userName: string }[];
  stock: VanStockItem[];
  /** Today's runs of this lorry, oldest first (cancelled loads are left out). */
  loads?: RouteTripLoad[];
  orderIds: string[];
  summary: RouteTripSummary;
}
