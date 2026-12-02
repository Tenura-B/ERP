import { Badge } from "@/components/ui/badge";

const statusVariantMap: Record<
  string,
  "success" | "warning" | "danger" | "default" | "navy" | "purple" | "secondary"
> = {
  // General & Inventory
  Active: "success",
  Healthy: "success",
  Approved: "success",
  Completed: "success",
  Paid: "success",
  Delivered: "success",
  "On Time": "success",
  Received: "success",
  Restocked: "success",
  Reconciled: "success",
  Posted: "success",
  Operational: "success",
  Available: "success",
  // In-progress / Pending
  "In Transit": "default",
  "On Route": "default",
  Dispatched: "default",
  "Loading": "default",
  "Pending Dispatch": "warning",
  "Picking & Packing": "navy",
  Confirmed: "navy",
  Ordered: "navy",
  "Counter POS": "purple",
  "Field Orders": "default",
  "Partially Paid": "warning",
  "Partially Delivered": "warning",
  "Partial": "warning",
  Pending: "warning",
  "Pending Approval": "warning",
  "Expiring Soon": "warning",
  "Low Stock": "warning",
  "In Maintenance": "warning",
  "Off Duty": "secondary",
  Quarantined: "warning",
  Delayed: "warning",
  Quotation: "purple",
  Draft: "secondary",
  Inactive: "secondary",
  Void: "secondary",
  Voided: "secondary",
  Reversed: "danger",
  Unpaid: "warning",
  Income: "success",
  Expense: "warning",
  "Supplier Payment": "danger",
  // Risk / Failures
  Overdue: "danger",
  Critical: "danger",
  "Out of Stock": "danger",
  Failed: "danger",
  Cancelled: "danger",
  "Written Off": "danger",
  Rejected: "danger",
  Expired: "danger",
  Damaged: "danger",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={statusVariantMap[status] ?? "secondary"}>{status}</Badge>
  );
}
