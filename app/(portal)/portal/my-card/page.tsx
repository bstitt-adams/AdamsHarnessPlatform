"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Camera, Copy, Download, ExternalLink, Eye, IdCard, Loader2, Nfc, Plus, Share2, Signature, Trash2, UserPlus, Users, X } from "lucide-react";
import { CardView } from "@/components/business-card/card-view";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { adamsFetch, adamsFetchJson } from "@/lib/adams-harness/client-api";
import { MAX_PHOTO_BYTES, leadsToCsv, toPublicCard, type BusinessCard, type Lead } from "@/lib/business-cards/card-rules";
import { compressPhoto } from "@/lib/receipts/compress-photo";

type MyCard = { card: BusinessCard | null; url: string | null; leads: Lead[] };
type Personal = { photo: string; linkedIn: string; bio: string; links: { label: string; url: string }[] };

const personalOf = (card: BusinessCard): Personal => ({
  photo: card.photo || "",
  linkedIn: card.linkedIn || "",
  bio: card.bio || "",
  links: card.links || [],
});

function download(name: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
}

/** An HTML block for Outlook's signature editor: name, title and a link to the card. */
function signatureHtml(card: BusinessCard, url: string) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return (
    `<table cellpadding="0" cellspacing="0" style="font-family:Arial,sans-serif;font-size:13px;color:#1e293b">` +
    `<tr><td style="padding-right:12px;border-right:3px solid #0072BC"><b style="font-size:15px">${esc(`${card.firstName} ${card.lastName}`)}</b><br>` +
    `${esc(card.title)}<br><span style="color:#0072BC">Adams Electric Company</span></td>` +
    `<td style="padding-left:12px">${card.cell ? `${esc(card.cell)}<br>` : ""}<a href="mailto:${esc(card.email)}" style="color:#1e293b">${esc(card.email)}</a><br>` +
    `<a href="${esc(url)}" style="color:#0072BC;font-weight:bold">My digital business card</a></td></tr></table>`
  );
}

export default function MyCardPage() {
  const [data, setData] = useState<MyCard | null>(null);
  const [draft, setDraft] = useState<Personal | null>(null);
  const [saving, setSaving] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [preview, setPreview] = useState(false);
  const qrRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    () =>
      adamsFetchJson<MyCard>("/api/me/business-card")
        .then((next) => {
          setData(next);
          setDraft(next.card ? personalOf(next.card) : null);
        })
        .catch((error) => {
          toast.error(error instanceof Error ? error.message : "Could not load your card");
        }),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading…
      </div>
    );
  }

  const { card, url, leads } = data;
  if (!card || !url || !draft) {
    return (
      <div className="p-6">
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IdCard className="h-5 w-5" /> My Business Card
            </CardTitle>
            <CardDescription>
              You do not have a digital business card yet. Cards are created from the business card order list that HR keeps.
              Ask HR to add you, using the email address you sign in with here.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(personalOf(card));
  const copy = async (text: string, done: string, html?: string) => {
    try {
      if (html && typeof ClipboardItem !== "undefined") {
        // Rich copy so the signature pastes formatted into Outlook.
        await navigator.clipboard.write([
          new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) }),
        ]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      toast.success(done);
    } catch {
      toast.error("Copy was blocked by the browser");
    }
  };

  const share = async () => {
    if (navigator.share) await navigator.share({ title: `${card.firstName} ${card.lastName}`, url }).catch(() => undefined);
    else await copy(url, "Link copied");
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      setDraft({ ...draft, photo: await compressPhoto(file, MAX_PHOTO_BYTES - 20 * 1024) });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not use that photo");
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await adamsFetchJson("/api/me/business-card", {
        method: "PATCH",
        body: JSON.stringify({ ...draft, links: draft.links.filter((l) => l.label.trim() || l.url.trim()) }),
      });
      toast.success("Card updated");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const removeLead = async (lead: Lead) => {
    const response = await adamsFetch(`/api/me/business-card/leads/${lead.id}`, { method: "DELETE" });
    if (!response.ok) {
      toast.error("Could not delete that contact");
      return;
    }
    toast.success(`Deleted ${lead.name}`);
    await load();
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <IdCard className="h-6 w-6" /> My Business Card
        </h1>
        <p className="text-sm text-muted-foreground">Share your Adams contact details from your phone, and keep the contacts people send back.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Share</CardTitle>
            <CardDescription>Anyone who scans this opens your card. No app needed.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <button
              type="button"
              onClick={() => setShowQr(true)}
              className="mx-auto block rounded-xl border bg-white p-3"
              aria-label="Show the QR code full screen"
            >
              <QRCodeSVG value={url} size={200} level="M" />
            </button>
            {/* Off-screen canvas: the SVG above cannot be saved as a PNG. */}
            <div ref={qrRef} className="hidden">
              <QRCodeCanvas value={url} size={1024} level="M" marginSize={4} />
            </div>
            <p className="break-all text-center text-xs text-muted-foreground">{url}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={() => void share()}>
                <Share2 className="mr-2 h-4 w-4" /> Share
              </Button>
              <Button variant="outline" onClick={() => void copy(url, "Link copied")}>
                <Copy className="mr-2 h-4 w-4" /> Copy link
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  const canvas = qrRef.current?.querySelector("canvas");
                  if (canvas) download(`${card.id}-qr.png`, canvas.toDataURL("image/png"));
                }}
              >
                <Download className="mr-2 h-4 w-4" /> QR image
              </Button>
              <Button variant="outline" onClick={() => setPreview(true)}>
                <Eye className="mr-2 h-4 w-4" /> Preview
              </Button>
              <Button variant="outline" className="col-span-2" onClick={() => void copy(url, "Signature copied. Paste it into Outlook.", signatureHtml(card, url))}>
                <Signature className="mr-2 h-4 w-4" /> Copy email signature
              </Button>
              <Button variant="ghost" className="col-span-2" asChild>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mr-2 h-4 w-4" /> Open my card
                </a>
              </Button>
            </div>
            <p className="flex gap-2 text-xs text-muted-foreground">
              <Nfc className="h-4 w-4 shrink-0" />
              <span>
                For tap-to-share, write the link above to any NFC tag or card with a free NFC writer app. On your phone, open your card and
                use the browser&apos;s Add to Home Screen for one-tap access.
              </span>
            </p>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: "Views", value: card.views, icon: Eye },
              { label: "Contact saves", value: card.saves, icon: UserPlus },
              { label: "Contacts received", value: card.leads, icon: Users },
            ].map(({ label, value, icon: Icon }) => (
              <Card key={label}>
                <CardContent className="p-4">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </p>
                  <p className="text-2xl font-bold">{value || 0}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Your details</CardTitle>
              <CardDescription>
                {card.firstName} {card.lastName} · {card.title} · {card.cell} · {card.email}. These come from HR&apos;s business card list; ask HR to
                change them.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-muted text-xl font-semibold">
                  {draft.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- inline base64 photo
                    <img src={draft.photo} alt="Your photo" className="h-full w-full object-cover" />
                  ) : (
                    `${card.firstName[0]}${card.lastName[0]}`
                  )}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                  <Camera className="h-4 w-4" /> {draft.photo ? "Change photo" : "Add photo"}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void pickPhoto(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
                {draft.photo && (
                  <Button variant="ghost" size="sm" onClick={() => setDraft({ ...draft, photo: "" })}>
                    Remove
                  </Button>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="linkedin">LinkedIn profile</Label>
                <Input id="linkedin" placeholder="https://www.linkedin.com/in/…" value={draft.linkedIn} onChange={(e) => setDraft({ ...draft, linkedIn: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bio">About you ({draft.bio.length}/300)</Label>
                <Textarea id="bio" rows={3} maxLength={300} value={draft.bio} onChange={(e) => setDraft({ ...draft, bio: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Links (up to 4)</Label>
                {draft.links.map((link, i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      aria-label={`Link ${i + 1} label`}
                      placeholder="Label"
                      maxLength={30}
                      className="w-40"
                      value={link.label}
                      onChange={(e) => setDraft({ ...draft, links: draft.links.map((l, j) => (j === i ? { ...l, label: e.target.value } : l)) })}
                    />
                    <Input
                      aria-label={`Link ${i + 1} address`}
                      placeholder="https://…"
                      value={link.url}
                      onChange={(e) => setDraft({ ...draft, links: draft.links.map((l, j) => (j === i ? { ...l, url: e.target.value } : l)) })}
                    />
                    <Button variant="ghost" size="icon" aria-label={`Remove link ${i + 1}`} onClick={() => setDraft({ ...draft, links: draft.links.filter((_, j) => j !== i) })}>
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                {draft.links.length < 4 && (
                  <Button variant="outline" size="sm" onClick={() => setDraft({ ...draft, links: [...draft.links, { label: "", url: "" }] })}>
                    <Plus className="mr-2 h-4 w-4" /> Add link
                  </Button>
                )}
              </div>
              <Button disabled={!dirty || saving} onClick={() => void save()}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save changes
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Contacts people sent you</CardTitle>
            <CardDescription>Only you can see these. Administrators see the count, not the contacts.</CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={leads.length === 0}
            onClick={() => download("my-contacts.csv", URL.createObjectURL(new Blob([leadsToCsv(leads)], { type: "text/csv" })))}
          >
            <Download className="mr-2 h-4 w-4" /> Export CSV
          </Button>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Note</TableHead>
                <TableHead>Date</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground">
                    Nobody has sent their details yet. The form is at the bottom of your card.
                  </TableCell>
                </TableRow>
              )}
              {leads.map((lead) => (
                <TableRow key={lead.id}>
                  <TableCell className="font-medium">{lead.name}</TableCell>
                  <TableCell>{lead.email && <a href={`mailto:${lead.email}`}>{lead.email}</a>}</TableCell>
                  <TableCell>{lead.phone && <a href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`}>{lead.phone}</a>}</TableCell>
                  <TableCell>{lead.company}</TableCell>
                  <TableCell className="max-w-xs whitespace-pre-line">{lead.note}</TableCell>
                  <TableCell>{new Date(lead.createdAtMs).toLocaleDateString("en-US")}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" aria-label={`Delete ${lead.name}`} onClick={() => void removeLead(lead)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={showQr} onOpenChange={setShowQr}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {card.firstName} {card.lastName}
            </DialogTitle>
            <DialogDescription>Point a phone camera at this code.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-center bg-white p-4">
            <QRCodeSVG value={url} size={320} level="M" />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-md">
          <DialogHeader className="sr-only">
            <DialogTitle>Card preview</DialogTitle>
            <DialogDescription>How your card looks to someone you share it with, including unsaved changes.</DialogDescription>
          </DialogHeader>
          <CardView card={{ ...toPublicCard(card), ...draft }} preview />
        </DialogContent>
      </Dialog>
    </div>
  );
}
