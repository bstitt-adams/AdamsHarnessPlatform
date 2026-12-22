"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Loader2, Printer, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";

interface QrCodeRow {
  id: string;
  teamMemberName: string;
  teamMemberEmail?: string;
  status: "active" | "inactive" | "revoked";
  tokenVersion: number;
}

export default function HardhatQrPrintPage() {
  const params = useParams<{ id: string }>();
  const codeId = params.id;
  const [code, setCode] = useState<QrCodeRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adamsFetchJson<{ codes: QrCodeRow[] }>("/api/admin/hardhat-qr");
      const found = (data.codes || []).find((c) => c.id === codeId);
      if (!found) setError("QR code not found.");
      else if (found.status === "revoked") setError("This QR code has been revoked — issue a new code before printing.");
      else setCode(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load QR code");
    } finally {
      setLoading(false);
    }
  }, [codeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const workerUrl = typeof window !== "undefined" ? `${window.location.origin}/worker/${codeId}` : `/worker/${codeId}`;

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <style>{`
        @media print {
          body * { visibility: hidden; }
          .print-badge, .print-badge * { visibility: visible; }
          .print-badge { position: absolute; left: 50%; top: 0; transform: translateX(-50%); }
          .no-print { display: none !important; }
          @page { margin: 0.25in; }
        }
      `}</style>

      <div className="no-print flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Print Hardhat QR Badge</h1>
          <p className="text-sm text-muted-foreground">
            Prints a 5&Prime;&times;5&Prime; badge — cut along the dashed border and tape to the hardhat.
          </p>
        </div>
        {code && (
          <Button onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Print badge
          </Button>
        )}
      </div>

      {loading ? (
        <div className="no-print flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : error ? (
        <div className="no-print flex items-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          <ShieldAlert className="h-4 w-4" /> {error}
        </div>
      ) : code ? (
        <div
          className="print-badge mx-auto flex flex-col items-center justify-between border-2 border-dashed border-slate-400 bg-white p-4 text-center text-black"
          style={{ width: "5in", height: "5in" }}
        >
          <div className="space-y-0.5">
            <div className="text-[10pt] font-bold uppercase tracking-widest">Adams Electric Company</div>
            <div className="text-[14pt] font-bold leading-tight">{code.teamMemberName}</div>
          </div>
          <QRCodeSVG value={workerUrl} size={400} level="M" includeMargin={false} style={{ width: "2.9in", height: "2.9in" }} />
          <div className="space-y-0.5">
            <div className="text-[9pt] font-semibold uppercase tracking-wider">Scan for worker info &amp; emergency contact</div>
            <div className="text-[7pt] text-slate-500">adams-electric.com · v{code.tokenVersion}</div>
          </div>
        </div>
      ) : null}

      {code && (
        <p className="no-print text-center text-xs text-muted-foreground">
          Encodes <code className="rounded bg-muted px-1">{workerUrl}</code>
        </p>
      )}
    </div>
  );
}
