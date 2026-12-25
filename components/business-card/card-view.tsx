"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Download,
  Globe,
  Linkedin,
  Link as LinkIcon,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  QrCode,
  Share2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { COMPANY_WEBSITE, type PublicCard } from "@/lib/business-cards/card-rules";

function Action({ href, icon: Icon, label, external }: { href: string; icon: React.ElementType; label: string; external?: boolean }) {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="flex flex-col items-center gap-1.5 rounded-xl border bg-white p-3 text-sm font-medium text-slate-700 shadow-sm transition hover:border-[#0072BC] hover:text-[#0072BC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0072BC]"
    >
      <Icon className="h-5 w-5 text-[#0072BC]" aria-hidden />
      {label}
    </a>
  );
}

/** The public face of a digital business card. `preview` turns off counting and the form. */
export function CardView({ card, preview = false }: { card: PublicCard; preview?: boolean }) {
  const name = `${card.firstName} ${card.lastName}`;
  const [url, setUrl] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", company: "", note: "", website: "" });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // The address is only known in the browser; the QR and share button need it.
    const here = `${window.location.origin}/card/${card.id}`;
    const timer = setTimeout(() => setUrl(here), 0);
    if (!preview) void fetch(`/api/public/card/${card.id}/view`, { method: "POST" }).catch(() => undefined);
    return () => clearTimeout(timer);
  }, [card.id, preview]);

  const digits = card.cell.replace(/[^\d+]/g, "");
  const address = [card.address, [card.city, card.state].filter(Boolean).join(", "), card.zip].filter(Boolean).join(" ");

  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title: name, text: `${name}, ${card.company}`, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      const response = await fetch(`/api/public/card/${card.id}/lead`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Could not send. Try again.");
      }
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send. Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-6 text-slate-900">
      <main className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-xl">
        <div className="bg-gradient-to-br from-[#0072BC] to-[#003a63] px-6 pb-16 pt-6">
          <Image
            src="/images/adamselectric_logo.png"
            alt="Adams Electric Company"
            width={160}
            height={48}
            className="h-10 w-auto rounded bg-white/95 p-1.5"
            priority
          />
        </div>

        <div className="-mt-12 px-6 pb-6">
          <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-4 border-white bg-slate-200 text-3xl font-semibold text-slate-600 shadow">
            {card.photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- inline base64 photo; nothing for the optimizer to fetch
              <img src={card.photo} alt="" className="h-full w-full object-cover" />
            ) : (
              <span aria-hidden>
                {card.firstName[0]}
                {card.lastName[0]}
              </span>
            )}
          </div>
          <h1 className="mt-3 text-2xl font-bold leading-tight">{name}</h1>
          {card.title && <p className="text-base text-slate-600">{card.title}</p>}
          <p className="text-sm font-medium text-[#0072BC]">{card.company}</p>
          {card.bio && <p className="mt-3 whitespace-pre-line text-sm text-slate-600">{card.bio}</p>}

          <Button asChild size="lg" className="mt-5 w-full bg-[#0072BC] text-base hover:bg-[#005a94]">
            <a href={`/api/public/card/${card.id}/vcard`} download={`${card.id}.vcf`}>
              <Download className="mr-2 h-5 w-5" aria-hidden /> Save contact
            </a>
          </Button>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {digits && <Action href={`tel:${digits}`} icon={Phone} label="Call" />}
            {digits && <Action href={`sms:${digits}`} icon={MessageSquare} label="Text" />}
            <Action href={`mailto:${card.email}`} icon={Mail} label="Email" />
            {address && (
              <Action
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                icon={MapPin}
                label="Directions"
                external
              />
            )}
            {card.linkedIn && <Action href={card.linkedIn} icon={Linkedin} label="LinkedIn" external />}
            <Action href={COMPANY_WEBSITE} icon={Globe} label="Website" external />
          </div>

          <dl className="mt-5 space-y-2 text-sm">
            {card.cell && (
              <div className="flex gap-3">
                <dt className="w-16 shrink-0 text-slate-500">Cell</dt>
                <dd>{card.cell}</dd>
              </div>
            )}
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-slate-500">Email</dt>
              <dd className="break-all">{card.email}</dd>
            </div>
            {address && (
              <div className="flex gap-3">
                <dt className="w-16 shrink-0 text-slate-500">Office</dt>
                <dd>{address}</dd>
              </div>
            )}
          </dl>

          {card.links && card.links.length > 0 && (
            <ul className="mt-5 space-y-2">
              {card.links.map((link) => (
                <li key={link.url}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium hover:border-[#0072BC] hover:text-[#0072BC]"
                  >
                    <LinkIcon className="h-4 w-4 text-[#0072BC]" aria-hidden /> {link.label}
                  </a>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => void share()} disabled={!url}>
              {copied ? <Check className="mr-2 h-4 w-4" aria-hidden /> : <Share2 className="mr-2 h-4 w-4" aria-hidden />}
              {copied ? "Link copied" : "Share"}
            </Button>
            <Button variant="outline" className="flex-1" onClick={() => setShowQr((v) => !v)} aria-expanded={showQr} disabled={!url}>
              <QrCode className="mr-2 h-4 w-4" aria-hidden /> {showQr ? "Hide QR" : "Show QR"}
            </Button>
          </div>
          {showQr && url && (
            <div className="mt-4 flex justify-center rounded-xl border bg-white p-4">
              <QRCodeSVG value={url} size={220} level="M" title={`QR code for ${name}'s card`} />
            </div>
          )}

          {!preview && (
            <section className="mt-6 rounded-2xl bg-slate-50 p-4" aria-labelledby="exchange">
              <h2 id="exchange" className="text-base font-semibold">
                Share your details with {card.firstName}
              </h2>
              {sent ? (
                <p className="mt-2 flex items-center gap-2 text-sm text-green-700" role="status">
                  <Check className="h-4 w-4" aria-hidden /> Sent. {card.firstName} has your details.
                </p>
              ) : (
                <form onSubmit={submit} className="mt-3 space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="lead-name">Name</Label>
                    <Input id="lead-name" required maxLength={100} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="lead-email">Email</Label>
                      <Input id="lead-email" type="email" maxLength={200} autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="lead-phone">Phone</Label>
                      <Input id="lead-phone" type="tel" maxLength={40} autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lead-company">Company</Label>
                    <Input id="lead-company" maxLength={100} autoComplete="organization" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lead-note">Note</Label>
                    <Textarea id="lead-note" rows={2} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                  </div>
                  {/* Honeypot: hidden from people and assistive technology, filled by form bots. */}
                  <input
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    className="hidden"
                    value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })}
                  />
                  {error && (
                    <p className="text-sm text-red-600" role="alert">
                      {error}
                    </p>
                  )}
                  <p className="text-xs text-slate-500">Add an email or a phone number. Only {card.firstName} sees what you send.</p>
                  <Button type="submit" className="w-full" disabled={sending}>
                    {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />} Send
                  </Button>
                </form>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
