"use client";

import { useState } from "react";
import Link from "next/link";
import type { SiteNavItem } from "@/lib/schema";
import { Menu, X, ChevronDown, Phone } from "lucide-react";

/**
 * Corporate site navbar — nav tree driven by the siteNav "main" doc.
 * Client component for the mobile drawer + desktop dropdowns.
 */
export function SiteNavbar({ nav, phone }: { nav: SiteNavItem[]; phone?: string }) {
  const [open, setOpen] = useState(false);
  const [drop, setDrop] = useState<string | null>(null);

  return (
    <header className="bg-white border-b sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 flex items-center justify-between h-16">
        <Link href="/corporate" className="font-bold text-xl tracking-tight">
          <span className="text-red-700">ADAMS</span> ELECTRIC
        </Link>
        <nav className="hidden md:flex items-center gap-1" aria-label="Site navigation">
          {nav.map((item) => (
            <div
              key={item.path + item.label}
              className="relative"
              onMouseEnter={() => setDrop(item.label)}
              onMouseLeave={() => setDrop(null)}
            >
              <Link
                href={item.path}
                className="px-3 py-2 text-sm font-medium text-zinc-700 hover:text-red-700 inline-flex items-center gap-1"
              >
                {item.label}
                {item.children?.length ? <ChevronDown className="h-3 w-3" /> : null}
              </Link>
              {item.children?.length && drop === item.label ? (
                <div className="absolute left-0 top-full bg-white border rounded shadow-lg py-1 min-w-48">
                  {item.children.map((c) => (
                    <Link key={c.path} href={c.path} className="block px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50 hover:text-red-700">
                      {c.label}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </nav>
        <div className="hidden md:flex items-center gap-4">
          {phone ? (
            <a href={`tel:${phone}`} className="text-sm font-semibold text-red-700 inline-flex items-center gap-1">
              <Phone className="h-4 w-4" /> {phone}
            </a>
          ) : null}
          <Link href="/portal" className="text-sm text-zinc-500 hover:text-zinc-800">
            Employee Login
          </Link>
        </div>
        <button className="md:hidden p-2" onClick={() => setOpen(!open)} aria-label="Toggle menu">
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>
      {open ? (
        <div className="md:hidden border-t px-4 py-3 space-y-1 bg-white">
          {nav.map((item) => (
            <div key={item.path + item.label}>
              <Link href={item.path} className="block py-2 font-medium" onClick={() => setOpen(false)}>
                {item.label}
              </Link>
              {item.children?.map((c) => (
                <Link key={c.path} href={c.path} className="block py-1.5 pl-4 text-sm text-zinc-600" onClick={() => setOpen(false)}>
                  {c.label}
                </Link>
              ))}
            </div>
          ))}
          {phone ? (
            <a href={`tel:${phone}`} className="block py-2 font-semibold text-red-700">
              Call {phone}
            </a>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}
