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
  type TeamMemberDoc,
  type UserOrderDoc,
  type UserReceiptDoc,
} from "@/lib/schema";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";
import { compressPhoto } from "@/lib/receipts/compress-photo";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_RECEIPT_PHOTOS,
  MAX_TOTAL_ATTACHMENT_BYTES,
  PAYMENT_METHODS,
  RECEIPT_CATEGORIES,
  findLikelyDuplicate,
  type ScannedReceipt,
} from "@/lib/receipts/receipt-rules";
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
  Settings2,
  Users,
  Camera,
  Mail,
  TriangleAlert,
} from "lucide-react";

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
  const [scanning, setScanning] = useState(false);
  const [emailingId, setEmailingId] = useState<string | null>(null);

  // Receipt import + sharing
  const [allReceipts, setAllReceipts] = useState<UserReceiptDoc[]>([]);
  const [members, setMembers] = useState<TeamMemberDoc[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [receiptSyncEnabled, setReceiptSyncEnabled] = useState(false);
  const [shareWith, setShareWith] = useState<string[]>([]);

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
      const [snap, memberSnap] = await Promise.all([
        getDocs(collection(db, COLLECTIONS.USER_RECEIPTS)),
        getDocs(collection(db, COLLECTIONS.TEAM_MEMBERS)),
      ]);
      const all: UserReceiptDoc[] = [];
      snap.forEach((d) => {
        all.push({ id: d.id, ...d.data() } as UserReceiptDoc);
      });
      setAllReceipts(all);
      setMembers(
        memberSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as TeamMemberDoc),
      );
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

  // Load this member's receipt-import/sharing preferences
  useEffect(() => {
    adamsFetchJson<{ receiptSyncEnabled: boolean; receiptShareWith: string[] }>(
      "/api/me/receipt-sync",
    )
      .then((s) => {
        setReceiptSyncEnabled(s.receiptSyncEnabled);
        setShareWith(s.receiptShareWith);
      })
      .catch(() => undefined); // no member record → controls stay off
  }, []);

  useEffect(() => {
    void loadOrders();
    void loadReceipts();
  }, [loadOrders, loadReceipts]);

  const isSupervisor = linkedTeamMember?.isSupervisor === true;
  const memberById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  );

  // Receipts from members who named me in their receiptShareWith list
  const sharedReceipts = useMemo(() => {
    if (!currentMemberId) return [];
    return allReceipts
      .filter(
        (r) =>
          r.requesterTeamMemberId &&
          r.requesterTeamMemberId !== currentMemberId &&
          memberById.get(r.requesterTeamMemberId)?.receiptShareWith?.includes(currentMemberId),
      )
      .sort((a, b) => (b.purchaseDate || "").localeCompare(a.purchaseDate || ""));
  }, [allReceipts, memberById, currentMemberId]);

  const sharedByMember = useMemo(() => {
    const totals = new Map<string, {
      id: string; name: string; count: number; total: number;
      months: Map<string, UserReceiptDoc[]>;
    }>();
    for (const r of sharedReceipts) {
      const cur = totals.get(r.requesterTeamMemberId) ?? {
        id: r.requesterTeamMemberId,
        months: new Map<string, UserReceiptDoc[]>(),
        name: r.requesterName || r.requesterEmail || "Unknown",
        count: 0,
        total: 0,
      };
      const month = r.purchaseDate?.match(/^\d{4}-(0[1-9]|1[0-2])\b/)?.[0] ?? "";
      const rows = cur.months.get(month) ?? [];
      rows.push(r);
      cur.months.set(month, rows);
      cur.count += 1;
      cur.total += r.amount || 0;
      totals.set(r.requesterTeamMemberId, cur);
    }
    return [...totals.values()].sort((a, b) => b.total - a.total);
  }, [sharedReceipts]);

  const saveReceiptSettings = async () => {
    setSavingSettings(true);
    try {
      const s = await adamsFetchJson<{
        receiptSyncEnabled: boolean;
        receiptShareWith: string[];
      }>("/api/me/receipt-sync", {
        method: "PATCH",
        body: JSON.stringify({ receiptSyncEnabled, receiptShareWith: shareWith }),
      });
      setReceiptSyncEnabled(s.receiptSyncEnabled);
      setShareWith(s.receiptShareWith);
      setSettingsOpen(false);
      toast.success("Receipt settings saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleShare = (id: string, on: boolean) =>
    setShareWith((prev) => (on ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));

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

  const attachmentBytes = (list: ReceiptAttachment[]) =>
    list.reduce((s, a) => s + Math.round((a.dataBase64.length * 3) / 4), 0);

  /** Fills blank fields from a photo; never replaces text the employee typed. */
  const applyScan = (fields: ScannedReceipt) => {
    setReceiptForm((prev) => {
      // Category and payment have defaults, so only a form nobody has started on takes them.
      const untouched = !prev.merchant && !prev.amount;
      return {
        ...prev,
        merchant: prev.merchant || fields.merchant || "",
        amount: prev.amount || (fields.amount !== undefined ? String(fields.amount) : ""),
        purchaseDate: prev.purchaseDate || fields.purchaseDate || "",
        orderNumber: prev.orderNumber || fields.orderNumber || "",
        category: untouched && fields.category ? fields.category : prev.category,
        paymentMethod: untouched && fields.paymentMethod ? fields.paymentMethod : prev.paymentMethod,
      };
    });
  };

  const handleReceiptFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const next = [...receiptAttachments];
    let addedPhoto = false;
    for (const file of Array.from(files)) {
      try {
        let attachment: ReceiptAttachment;
        if (file.type.startsWith("image/")) {
          const photos = next.filter((a) => a.mimeType.startsWith("image/")).length;
          if (photos >= MAX_RECEIPT_PHOTOS) {
            toast.error(`Up to ${MAX_RECEIPT_PHOTOS} photos per receipt`);
            continue;
          }
          // Phone photos are several MB; shrink them instead of rejecting them.
          attachment = {
            name: `receipt-page-${photos + 1}.jpg`,
            mimeType: "image/jpeg",
            dataBase64: await compressPhoto(file),
          };
        } else {
          if (file.size > MAX_ATTACHMENT_BYTES) {
            toast.error(`${file.name} is over 650 KB — too large for inline storage`);
            continue;
          }
          attachment = {
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            dataBase64: await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
              reader.readAsDataURL(file);
            }),
          };
        }
        if (attachmentBytes([...next, attachment]) > MAX_TOTAL_ATTACHMENT_BYTES) {
          toast.error("Total attachments exceed ~800 KB per receipt");
          continue;
        }
        next.push(attachment);
        addedPhoto ||= attachment.mimeType === "image/jpeg";
      } catch (err) {
        toast.error(err instanceof Error ? err.message : `Could not add ${file.name}`);
      }
    }
    setReceiptAttachments(next);
    if (!addedPhoto) return;

    setScanning(true);
    try {
      const { fields } = await adamsFetchJson<{ fields: ScannedReceipt }>("/api/me/receipts/scan", {
        method: "POST",
        body: JSON.stringify({
          images: next.filter((a) => a.mimeType === "image/jpeg").map((a) => a.dataBase64),
        }),
      });
      if (Object.keys(fields).length === 0) throw new Error("nothing read");
      applyScan(fields);
      toast.success("Details read from the photo. Check them before saving.");
    } catch {
      toast.message("Could not read the receipt. Enter the details by hand.");
    } finally {
      setScanning(false);
    }
  };

  /** Emails the owner a copy. The scanner skips these, so no duplicate is imported. */
  const emailReceiptCopy = async (id: string) => {
    setEmailingId(id);
    try {
      const sent = await adamsFetchJson<{ emailedAt: string; emailedTo: string }>(
        `/api/me/receipts/${id}/email`,
        { method: "POST" },
      );
      toast.success(`Copy emailed to ${sent.emailedTo}`);
      setReceiptDetail((prev) => (prev?.id === id ? { ...prev, ...sent } : prev));
      await loadReceipts();
    } catch {
      toast.error("The receipt is saved, but the email copy was not sent. Open the receipt to resend it.");
    } finally {
      setEmailingId(null);
    }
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
      const saved = await addDoc(collection(db, COLLECTIONS.USER_RECEIPTS), {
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
        importedFrom: "manual",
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
      // The Postgres shim returns a path-only reference; Firestore returns an id.
      const savedId = saved.id || saved.path.split("/").pop();
      if (savedId) void emailReceiptCopy(savedId);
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

  // Same total on the same day as a receipt already on file, e.g. one the email scanner imported.
  const likelyDuplicate = useMemo(
    () =>
      findLikelyDuplicate(receipts, {
        merchant: receiptForm.merchant,
        amount: Number(receiptForm.amount),
        purchaseDate: receiptForm.purchaseDate,
      }),
    [receipts, receiptForm.merchant, receiptForm.amount, receiptForm.purchaseDate],
  );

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
          {(sharedReceipts.length > 0 || isSupervisor) && (
            <TabsTrigger value="shared">
              <Users className="mr-1.5 h-4 w-4" />
              {isSupervisor ? "Team Receipts" : "Shared with me"} ({sharedReceipts.length})
            </TabsTrigger>
          )}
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
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSettingsOpen(true)}
                >
                  <Settings2 className="mr-1.5 h-4 w-4" />
                  Import &amp; sharing
                  {receiptSyncEnabled && (
                    <span className="ml-1.5 h-2 w-2 rounded-full bg-green-500" title="Mailbox import on" />
                  )}
                </Button>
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
                      <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed p-3">
                        <label className="cursor-pointer inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                          <Camera className="h-4 w-4" />
                          Take photo
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => {
                              void handleReceiptFiles(e.target.files);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        <p className="text-sm text-muted-foreground" role="status">
                          {scanning ? (
                            <span className="inline-flex items-center gap-2">
                              <Loader2 className="h-4 w-4 animate-spin" /> Reading the receipt…
                            </span>
                          ) : (
                            `Up to ${MAX_RECEIPT_PHOTOS} pages. The details below fill in from the photo.`
                          )}
                        </p>
                      </div>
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
                        <Label>Attachments (photos are resized; PDFs ≤650 KB)</Label>
                        <label className="cursor-pointer inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                          <Paperclip className="h-4 w-4 text-primary" />
                          Attach files
                          <input
                            type="file"
                            multiple
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={(e) => {
                              void handleReceiptFiles(e.target.files);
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
                    {likelyDuplicate && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
                      >
                        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <span>
                          {likelyDuplicate.confident ? "This looks like a receipt already on file: " : "A receipt with the same total and date is already on file: "}
                          <b>
                            {likelyDuplicate.receipt.merchant} {fmtUsd(likelyDuplicate.receipt.amount)}
                          </b>{" "}
                          on {likelyDuplicate.receipt.purchaseDate}
                          {likelyDuplicate.receipt.importedFrom === "email" ? " (imported from email)" : ""}.
                        </span>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">
                      A copy is emailed to you when you save.
                    </p>
                    <DialogFooter>
                      <Button
                        variant="outline"
                        onClick={() => setReceiptDialogOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        onClick={() => void handleCreateReceipt()}
                        disabled={savingReceipt || scanning}
                      >
                        {savingReceipt ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : null}
                        {likelyDuplicate ? "Save anyway" : "Save Receipt"}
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

        <TabsContent value="shared" className="space-y-4">
          {isSupervisor && sharedByMember.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {sharedByMember.map((m) => (
                <Card key={m.id}>
                  <CardContent className="pt-4 pb-4">
                    <p className="text-xs text-muted-foreground truncate">{m.name}</p>
                    <p className="text-xl font-semibold">{fmtUsd(m.total)}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.count} receipt{m.count === 1 ? "" : "s"} shared
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                {isSupervisor ? "Team Receipts" : "Shared with me"} ({sharedReceipts.length})
              </CardTitle>
              <CardDescription>
                Receipts from team members who shared them with you
                {isSupervisor ? " — aggregated across everyone sharing with you" : ""}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {sharedReceipts.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {isSupervisor
                    ? "No team members are sharing receipts with you yet. They can add you under Receipts → Import & sharing."
                    : "Nobody has shared receipts with you yet."}
                </p>
              ) : (
                sharedByMember.map((person) => (
                  <details key={person.id} className="border-b py-3" open={sharedByMember.length === 1}>
                    <summary className="cursor-pointer font-semibold">
                      {person.name} · {person.count} receipts · {fmtUsd(person.total)}
                    </summary>
                    {[...person.months].map(([month, rows]) => (
                      <section key={month} className="mt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted p-3 text-sm font-medium">
                          <span>
                            {month
                              ? new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", {
                                  month: "long",
                                  year: "numeric",
                                })
                              : "Undated"}
                            {" · "}
                            {rows.length} receipts ·{" "}
                            {fmtUsd(rows.reduce((sum, r) => sum + (r.amount || 0), 0))}
                          </span>
                          {month &&
                            (isSupervisor || profile.role === "admin" || profile.role === "superadmin") && (
                              <Button size="sm" variant="outline" asChild>
                                <a
                                  href={`/portal/reports?person=${encodeURIComponent(person.id)}&month=${month}`}
                                >
                                  Generate expense report
                                </a>
                              </Button>
                            )}
                        </div>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Date</TableHead>
                              <TableHead>Merchant</TableHead>
                              <TableHead>Category</TableHead>
                              <TableHead>Amount</TableHead>
                              <TableHead>Jobsite</TableHead>
                              <TableHead>Files</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {rows.map((r) => (
                              <TableRow
                                key={r.id}
                                className="cursor-pointer hover:bg-muted/50"
                                onClick={() => setReceiptDetail(r)}
                              >
                                <TableCell className="text-xs">{r.purchaseDate || "—"}</TableCell>
                                <TableCell className="font-medium">{r.merchant}</TableCell>
                                <TableCell>
                                  <Badge variant="secondary" className="text-xs">
                                    {r.category}
                                  </Badge>
                                </TableCell>
                                <TableCell>{fmtUsd(r.amount)}</TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.jobsite || "—"}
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
                      </section>
                    ))}
                  </details>
                ))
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
                {receiptDetail.emailedAt
                  ? ` · Copy emailed to ${receiptDetail.emailedTo} on ${new Date(receiptDetail.emailedAt).toLocaleDateString("en-US")}`
                  : ""}
              </p>
              {receipts.some((r) => r.id === receiptDetail.id) && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={emailingId === receiptDetail.id}
                  onClick={() => void emailReceiptCopy(receiptDetail.id)}
                >
                  {emailingId === receiptDetail.id ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="mr-2 h-4 w-4" />
                  )}
                  {receiptDetail.emailedAt ? "Email me another copy" : "Email me a copy"}
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Receipt import & sharing settings */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings2 className="h-5 w-5" />
              Receipt import &amp; sharing
            </DialogTitle>
            <DialogDescription>
              Control whether the scheduler scans your Outlook mailbox for
              receipts, and who can see them.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-2">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border"
                checked={receiptSyncEnabled}
                onChange={(e) => setReceiptSyncEnabled(e.target.checked)}
              />
              <span>
                <span className="block text-sm font-medium">
                  Import receipts from my Outlook inbox
                </span>
                <span className="block text-xs text-muted-foreground">
                  The scheduler periodically scans your inbox for receipt,
                  invoice, and order-confirmation emails, extracts the details,
                  and files them under your receipts — including attachments.
                </span>
              </span>
            </label>
            <div>
              <p className="text-sm font-medium mb-1">Share my receipts with</p>
              <p className="text-xs text-muted-foreground mb-2">
                Selected team members can view your receipts (e.g. your
                supervisor for expense review).
              </p>
              <div className="max-h-56 overflow-y-auto rounded-md border p-2 space-y-1">
                {members
                  .filter((m) => m.id !== currentMemberId && m.status !== "inactive")
                  .sort((a, b) =>
                    `${a.firstName} ${a.lastName}`.localeCompare(
                      `${b.firstName} ${b.lastName}`,
                    ),
                  )
                  .map((m) => (
                    <label
                      key={m.id}
                      className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted/60"
                    >
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border"
                        checked={shareWith.includes(m.id)}
                        onChange={(e) => toggleShare(m.id, e.target.checked)}
                      />
                      <span>
                        {`${m.firstName || ""} ${m.lastName || ""}`.trim() || m.emailPrimary}
                      </span>
                      {m.isSupervisor && (
                        <Badge variant="outline" className="ml-auto text-[10px]">
                          supervisor
                        </Badge>
                      )}
                    </label>
                  ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void saveReceiptSettings()} disabled={savingSettings}>
              {savingSettings ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
