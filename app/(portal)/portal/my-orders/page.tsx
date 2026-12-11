"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  collection,
  getDocs,
  addDoc,
  Timestamp,
} from "@/lib/db/client-shim";
import { auth, db } from "@/lib/firebase";
import {
  COLLECTIONS,
  type ReceiptAttachment,
  type UserOrderDoc,
  type UserReceiptDoc,
} from "@/lib/schema";
import { useUserProfile } from "@/contexts/user-profile-context";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Package,
  Plus,
  Search,
  Loader2,
  Receipt,
  Paperclip,
  Download,
  X,
} from "lucide-react";

const RECEIPT_CATEGORIES = [
  "Materials",
  "Tools",
  "Fuel",
  "Meals",
  "Travel/Lodging",
  "Safety Equipment",
  "Office Supplies",
  "Training",
  "Other",
];

const PAYMENT_METHODS = [
  "Company Card",
  "Personal Card",
  "Cash",
  "Check",
  "Other",
];

const MAX_ATTACHMENT_BYTES = 650 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 800 * 1024;

const fmtUsd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n,
  );

const monthLabel = (ym: string) => {
  if (!/^\d{4}-\d{2}$/.test(ym)) return "Unknown";
  const d = new Date(`${ym}-02T00:00:00`);
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
};

export default function MyOrdersPage() {
  const { linkedTeamMember, profile, isMasqueradingUser } = useUserProfile();
  const [orders, setOrders] = useState<UserOrderDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    orderNumber: "",
    itemSummary: "",
    jobsite: "",
    vendor: "",
    quantity: "1",
    expectedDeliveryDate: "",
    notes: "",
  });

  const [receipts, setReceipts] = useState<UserReceiptDoc[]>([]);
  const [receiptSearch, setReceiptSearch] = useState("");
  const [receiptCategory, setReceiptCategory] = useState("all");
  const [receiptDialogOpen, setReceiptDialogOpen] = useState(false);
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [receiptDetail, setReceiptDetail] = useState<UserReceiptDoc | null>(null);
  const [receiptForm, setReceiptForm] = useState({
    merchant: "",
    amount: "",
    purchaseDate: "",
    category: "Materials",
    paymentMethod: "Company Card",
    jobsite: "",
    orderNumber: "",
    notes: "",
    tags: "",
  });
  const [receiptAttachments, setReceiptAttachments] = useState<
    ReceiptAttachment[]
  >([]);

  const viewedName = linkedTeamMember
    ? `${linkedTeamMember.firstName} ${linkedTeamMember.lastName}`.trim()
    : profile.firstName
      ? `${profile.firstName} ${profile.lastName}`.trim()
      : profile.email || "Current User";

  const currentMemberId = linkedTeamMember?.id || "";
  const currentEmail = (linkedTeamMember?.emailPrimary || profile.email || "").toLowerCase();
  const currentUid = linkedTeamMember?.firebaseUid || auth?.currentUser?.uid || "";

  const loadOrders = useCallback(async () => {
    if (!db) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, COLLECTIONS.USER_ORDERS));
      const all: UserOrderDoc[] = [];
      snap.forEach((d) => {
        all.push({ id: d.id, ...d.data() } as UserOrderDoc);
      });

      const mine = all.filter((o) => {
        if (currentMemberId && o.requesterTeamMemberId === currentMemberId) return true;
        if (currentEmail && (o.requesterEmail || "").toLowerCase() === currentEmail) return true;
        if (currentUid && o.requesterUid && o.requesterUid === currentUid) return true;
        return false;
      });
      setOrders(mine);
    } catch (err) {
      console.error("Failed to load user orders:", err);
      toast.error("Failed to load orders");
    } finally {
      setLoading(false);
    }
  }, [currentMemberId, currentEmail, currentUid]);

  const loadReceipts = useCallback(async () => {
    if (!db) return;
    try {
      const snap = await getDocs(collection(db, COLLECTIONS.USER_RECEIPTS));
      const all: UserReceiptDoc[] = [];
      snap.forEach((d) => {
        all.push({ id: d.id, ...d.data() } as UserReceiptDoc);
      });
      const mine = all.filter((r) => {
        if (currentMemberId && r.requesterTeamMemberId === currentMemberId)
          return true;
        if (
          currentEmail &&
          (r.requesterEmail || "").toLowerCase() === currentEmail
        )
          return true;
        if (currentUid && r.requesterUid && r.requesterUid === currentUid)
          return true;
        return false;
      });
      mine.sort((a, b) => (b.purchaseDate || "").localeCompare(a.purchaseDate || ""));
      setReceipts(mine);
    } catch (err) {
      console.error("Failed to load user receipts:", err);
    }
  }, [currentMemberId, currentEmail, currentUid]);

  useEffect(() => {
    void loadOrders();
    void loadReceipts();
  }, [loadOrders, loadReceipts]);

  const handleCreateOrder = async () => {
    if (!db || !formData.itemSummary.trim() || !formData.jobsite.trim()) {
      toast.error("Please enter the material/item summary and jobsite");
      return;
    }
    setSaving(true);
    try {
      const poNumber =
        formData.orderNumber.trim() ||
        `PO-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;

      await addDoc(collection(db, COLLECTIONS.USER_ORDERS), {
        requesterTeamMemberId: currentMemberId || currentUid,
        requesterName: viewedName,
        requesterEmail: currentEmail,
        requesterUid: currentUid,
        orderNumber: poNumber,
        itemSummary: formData.itemSummary.trim(),
        jobsite: formData.jobsite.trim(),
        vendor: formData.vendor.trim(),
        quantity: Math.max(1, Number(formData.quantity) || 1),
        status: "requested",
        expectedDeliveryDate: formData.expectedDeliveryDate || "",
        notes: formData.notes.trim(),
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      toast.success(`Submitted order ${poNumber}`);
      setFormData({
        orderNumber: "",
        itemSummary: "",
        jobsite: "",
        vendor: "",
        quantity: "1",
        expectedDeliveryDate: "",
        notes: "",
      });
      setDialogOpen(false);
      await loadOrders();
    } catch {
      toast.error("Failed to submit order");
    } finally {
      setSaving(false);
    }
  };

  const handleReceiptFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const existingBytes = receiptAttachments.reduce(
      (s, a) => s + Math.round((a.dataBase64.length * 3) / 4),
      0,
    );
    Array.from(files).forEach((file) => {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`${file.name} is over 650 KB — too large for inline storage`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== "string") return;
        setReceiptAttachments((prev) => {
          const nextBytes =
            prev.reduce((s, a) => s + Math.round((a.dataBase64.length * 3) / 4), 0) +
            file.size;
          if (existingBytes + nextBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
            toast.error("Total attachments exceed ~800 KB per receipt");
            return prev;
          }
          return [
            ...prev,
            {
              name: file.name,
              mimeType: file.type || "application/octet-stream",
              dataBase64: reader.result as string,
            },
          ];
        });
      };
      reader.readAsDataURL(file);
    });
  };

  const handleCreateReceipt = async () => {
    if (!db) return;
    const amount = Number(receiptForm.amount);
    if (
      !receiptForm.merchant.trim() ||
      !(amount > 0) ||
      !receiptForm.purchaseDate ||
      !receiptForm.category
    ) {
      toast.error("Merchant, amount, purchase date and category are required");
      return;
    }
    setSavingReceipt(true);
    try {
      const tags = receiptForm.tags
        .split(/[,\s]+/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      await addDoc(collection(db, COLLECTIONS.USER_RECEIPTS), {
        requesterTeamMemberId: currentMemberId || currentUid,
        requesterName: viewedName,
        requesterEmail: currentEmail,
        requesterUid: currentUid,
        merchant: receiptForm.merchant.trim(),
        amount,
        purchaseDate: receiptForm.purchaseDate,
        category: receiptForm.category,
        paymentMethod: receiptForm.paymentMethod || "",
        jobsite: receiptForm.jobsite.trim(),
        orderNumber: receiptForm.orderNumber.trim(),
        notes: receiptForm.notes.trim(),
        tags,
        attachments: receiptAttachments,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      toast.success(`Logged receipt from ${receiptForm.merchant.trim()}`);
      setReceiptForm({
        merchant: "",
        amount: "",
        purchaseDate: "",
        category: "Materials",
        paymentMethod: "Company Card",
        jobsite: "",
        orderNumber: "",
        notes: "",
        tags: "",
      });
      setReceiptAttachments([]);
      setReceiptDialogOpen(false);
      await loadReceipts();
    } catch {
      toast.error("Failed to save receipt");
    } finally {
      setSavingReceipt(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.itemSummary.toLowerCase().includes(q) ||
        o.jobsite.toLowerCase().includes(q) ||
        (o.vendor || "").toLowerCase().includes(q) ||
        o.status.toLowerCase().includes(q)
    );
  }, [orders, search]);

  const filteredReceipts = useMemo(() => {
    const q = receiptSearch.trim().toLowerCase();
    return receipts.filter((r) => {
      if (receiptCategory !== "all" && r.category !== receiptCategory)
        return false;
      if (!q) return true;
      return (
        r.merchant.toLowerCase().includes(q) ||
        (r.jobsite || "").toLowerCase().includes(q) ||
        (r.orderNumber || "").toLowerCase().includes(q) ||
        (r.notes || "").toLowerCase().includes(q) ||
        r.tags.some((t) => t.includes(q))
      );
    });
  }, [receipts, receiptSearch, receiptCategory]);

  const monthlyTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of receipts) {
      const key = (r.purchaseDate || "").slice(0, 7) || "unknown";
      map.set(key, (map.get(key) || 0) + (r.amount || 0));
    }
    let running = 0;
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, total]) => {
        running += total;
        return { month, label: monthLabel(month), total, running };
      });
  }, [receipts]);

  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of receipts) {
      const key = r.category || "Other";
      map.set(key, (map.get(key) || 0) + (r.amount || 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [receipts]);

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
            <span>My Mission Critical</span>
            <span>/</span>
            <span>My Orders</span>
            {isMasqueradingUser && (
              <Badge variant="outline" className="border-amber-500 text-amber-600">
                Viewing as {viewedName}
              </Badge>
            )}
          </div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Package className="h-6 w-6 text-primary" />
            My Orders
          </h1>
          <p className="text-sm text-muted-foreground">
            Material and equipment orders requested by {viewedName}.
          </p>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Request Material / Order
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[520px]">
            <DialogHeader>
              <DialogTitle>New Material / Equipment Order</DialogTitle>
              <DialogDescription>
                Submit a material or tool order tracked under {viewedName}.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-2">
              <div className="space-y-1.5">
                <Label>Material / Item Summary *</Label>
                <Input
                  value={formData.itemSummary}
                  onChange={(e) =>
                    setFormData({ ...formData, itemSummary: e.target.value })
                  }
                  placeholder="e.g. 500ft 3/4 EMT Conduit & Fittings"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Jobsite / Project *</Label>
                  <Input
                    value={formData.jobsite}
                    onChange={(e) =>
                      setFormData({ ...formData, jobsite: e.target.value })
                    }
                    placeholder="Charlotte Data Center"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>PO / Order # (optional)</Label>
                  <Input
                    value={formData.orderNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, orderNumber: e.target.value })
                    }
                    placeholder="Auto-generated if blank"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Supplier / Vendor</Label>
                  <Input
                    value={formData.vendor}
                    onChange={(e) =>
                      setFormData({ ...formData, vendor: e.target.value })
                    }
                    placeholder="Graybar / Mayer Electric"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Quantity</Label>
                  <Input
                    type="number"
                    min="1"
                    value={formData.quantity}
                    onChange={(e) =>
                      setFormData({ ...formData, quantity: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Needed By Date</Label>
                <Input
                  type="date"
                  value={formData.expectedDeliveryDate}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      expectedDeliveryDate: e.target.value,
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Delivery Notes</Label>
                <Textarea
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData({ ...formData, notes: e.target.value })
                  }
                  rows={2}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void handleCreateOrder()} disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Submit Order
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Tabs defaultValue="orders" className="space-y-4">
        <TabsList>
          <TabsTrigger value="orders">Orders ({filtered.length})</TabsTrigger>
          <TabsTrigger value="receipts">
            Receipts ({filteredReceipts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="orders">
          {/* Orders Table */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <CardTitle>Orders for {viewedName} ({filtered.length})</CardTitle>
                <CardDescription>
                  Real-time status of your material and equipment requests.
                </CardDescription>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search my orders..."
                  className="pl-9 h-9"
                />
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : filtered.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No orders found for {viewedName}.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Order #</TableHead>
                      <TableHead>Material / Item</TableHead>
                      <TableHead>Jobsite</TableHead>
                      <TableHead>Vendor</TableHead>
                      <TableHead>Qty</TableHead>
                      <TableHead>Needed By</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((ord) => (
                      <TableRow key={ord.id}>
                        <TableCell className="font-mono text-xs">
                          {ord.orderNumber}
                        </TableCell>
                        <TableCell className="font-medium">
                          {ord.itemSummary}
                        </TableCell>
                        <TableCell>{ord.jobsite}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {ord.vendor || "—"}
                        </TableCell>
                        <TableCell>{ord.quantity}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {ord.expectedDeliveryDate || "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="capitalize">
                            {ord.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="receipts" className="space-y-4">
          {/* Monthly running totals */}
          {monthlyTotals.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {monthlyTotals.map((m) => (
                <Card key={m.month}>
                  <CardContent className="pt-4 pb-4">
                    <p className="text-xs text-muted-foreground">{m.label}</p>
                    <p className="text-xl font-semibold">{fmtUsd(m.total)}</p>
                    <p className="text-xs text-muted-foreground">
                      Running total: {fmtUsd(m.running)}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {categoryTotals.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {categoryTotals.map(([cat, total]) => (
                <Badge key={cat} variant="secondary" className="text-xs">
                  {cat}: {fmtUsd(total)}
                </Badge>
              ))}
            </div>
          )}

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-primary" />
                  Receipts for {viewedName} ({filteredReceipts.length})
                </CardTitle>
                <CardDescription>
                  Purchase receipts with monthly spend tracking.
                </CardDescription>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                <Select
                  value={receiptCategory}
                  onValueChange={setReceiptCategory}
                >
                  <SelectTrigger className="h-9 w-full sm:w-44">
                    <SelectValue placeholder="All categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {RECEIPT_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={receiptSearch}
                    onChange={(e) => setReceiptSearch(e.target.value)}
                    placeholder="Search receipts..."
                    className="pl-9 h-9"
                  />
                </div>
                <Dialog
                  open={receiptDialogOpen}
                  onOpenChange={setReceiptDialogOpen}
                >
                  <DialogTrigger asChild>
                    <Button size="sm">
                      <Plus className="mr-2 h-4 w-4" />
                      Log Receipt
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-[560px]">
                    <DialogHeader>
                      <DialogTitle>Log a Receipt</DialogTitle>
                      <DialogDescription>
                        Record a purchase receipt for {viewedName}.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-2">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label>Merchant / Vendor *</Label>
                          <Input
                            value={receiptForm.merchant}
                            onChange={(e) =>
                              setReceiptForm({
                                ...receiptForm,
                                merchant: e.target.value,
                              })
                            }
                            placeholder="Home Depot, Sheetz, Graybar…"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Total Amount *</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={receiptForm.amount}
                            onChange={(e) =>
                              setReceiptForm({
                                ...receiptForm,
                                amount: e.target.value,
                              })
                            }
                            placeholder="0.00"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label>Purchase Date *</Label>
                          <Input
                            type="date"
                            value={receiptForm.purchaseDate}
                            onChange={(e) =>
                              setReceiptForm({
                                ...receiptForm,
                                purchaseDate: e.target.value,
                              })
                            }
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Category *</Label>
                          <Select
                            value={receiptForm.category}
                            onValueChange={(v) =>
                              setReceiptForm({ ...receiptForm, category: v })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {RECEIPT_CATEGORIES.map((c) => (
                                <SelectItem key={c} value={c}>
                                  {c}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label>Payment Method</Label>
                          <Select
                            value={receiptForm.paymentMethod}
                            onValueChange={(v) =>
                              setReceiptForm({
                                ...receiptForm,
                                paymentMethod: v,
                              })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {PAYMENT_METHODS.map((m) => (
                                <SelectItem key={m} value={m}>
                                  {m}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label>Jobsite / Project</Label>
                          <Input
                            value={receiptForm.jobsite}
                            onChange={(e) =>
                              setReceiptForm({
                                ...receiptForm,
                                jobsite: e.target.value,
                              })
                            }
                            placeholder="Charlotte Data Center"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label>PO / Order #</Label>
                          <Input
                            value={receiptForm.orderNumber}
                            onChange={(e) =>
                              setReceiptForm({
                                ...receiptForm,
                                orderNumber: e.target.value,
                              })
                            }
                            placeholder="Optional"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Tags</Label>
                          <Input
                            value={receiptForm.tags}
                            onChange={(e) =>
                              setReceiptForm({
                                ...receiptForm,
                                tags: e.target.value,
                              })
                            }
                            placeholder="safety, fleet, qts"
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label>Notes</Label>
                        <Textarea
                          value={receiptForm.notes}
                          onChange={(e) =>
                            setReceiptForm({
                              ...receiptForm,
                              notes: e.target.value,
                            })
                          }
                          rows={2}
                          placeholder="What was purchased / why"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Attachments (photo / PDF, ≤650 KB each)</Label>
                        <label className="cursor-pointer inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                          <Paperclip className="h-4 w-4 text-primary" />
                          Attach files
                          <input
                            type="file"
                            multiple
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={(e) => {
                              handleReceiptFiles(e.target.files);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        {receiptAttachments.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {receiptAttachments.map((a, i) => (
                              <Badge
                                key={i}
                                variant="secondary"
                                className="text-xs gap-1"
                              >
                                {a.name}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReceiptAttachments((prev) =>
                                      prev.filter((_, j) => j !== i),
                                    )
                                  }
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <DialogFooter>
                      <Button
                        variant="outline"
                        onClick={() => setReceiptDialogOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        onClick={() => void handleCreateReceipt()}
                        disabled={savingReceipt}
                      >
                        {savingReceipt ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : null}
                        Save Receipt
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              {filteredReceipts.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No receipts found for {viewedName}.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Merchant</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Jobsite</TableHead>
                      <TableHead>Order #</TableHead>
                      <TableHead>Files</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredReceipts.map((r) => (
                      <TableRow
                        key={r.id}
                        className="cursor-pointer hover:bg-muted/50"
                        onClick={() => setReceiptDetail(r)}
                      >
                        <TableCell className="text-xs">
                          {r.purchaseDate || "—"}
                        </TableCell>
                        <TableCell className="font-medium">
                          {r.merchant}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-xs">
                            {r.category}
                          </Badge>
                        </TableCell>
                        <TableCell>{fmtUsd(r.amount)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {r.jobsite || "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {r.orderNumber || "—"}
                        </TableCell>
                        <TableCell>
                          {r.attachments?.length ? (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <Paperclip className="h-3.5 w-3.5" />
                              {r.attachments.length}
                            </span>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Receipt detail dialog */}
      <Dialog
        open={receiptDetail !== null}
        onOpenChange={(open) => {
          if (!open) setReceiptDetail(null);
        }}
      >
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{receiptDetail?.merchant}</DialogTitle>
            <DialogDescription>
              {receiptDetail?.purchaseDate} ·{" "}
              {receiptDetail ? fmtUsd(receiptDetail.amount) : ""}
            </DialogDescription>
          </DialogHeader>
          {receiptDetail && (
            <div className="grid gap-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Category</p>
                  <Badge variant="secondary" className="mt-1">
                    {receiptDetail.category}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Payment</p>
                  <p>{receiptDetail.paymentMethod || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Jobsite</p>
                  <p>{receiptDetail.jobsite || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Order #</p>
                  <p className="font-mono text-xs">
                    {receiptDetail.orderNumber || "—"}
                  </p>
                </div>
              </div>
              {receiptDetail.notes && (
                <div>
                  <p className="text-xs text-muted-foreground">Notes</p>
                  <p>{receiptDetail.notes}</p>
                </div>
              )}
              {receiptDetail.tags?.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {receiptDetail.tags.map((t) => (
                    <Badge key={t} variant="outline" className="text-xs">
                      #{t}
                    </Badge>
                  ))}
                </div>
              )}
              {receiptDetail.attachments?.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Attachments</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {receiptDetail.attachments.map((a, i) =>
                      a.dataBase64.startsWith("data:image/") ? (
                        <a
                          key={i}
                          href={a.dataBase64}
                          download={a.name}
                          className="block"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={a.dataBase64}
                            alt={a.name}
                            className="max-h-40 rounded-md border object-contain"
                          />
                        </a>
                      ) : (
                        <a
                          key={i}
                          href={a.dataBase64}
                          download={a.name}
                          className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted"
                        >
                          <Download className="h-4 w-4" />
                          {a.name}
                        </a>
                      ),
                    )}
                  </div>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Logged by {receiptDetail.requesterName}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
