"use client";

import { useState } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";

interface Hit {
  kind: "page" | "project" | "job" | "announcement";
  title: string;
  summary?: string;
  href: string;
}

const KIND_LABEL: Record<Hit["kind"], string> = {
  page: "Page",
  project: "Project",
  job: "Career",
  announcement: "News",
};

export function SiteSearch() {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async () => {
    if (!q.trim()) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/site/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      setHits(data.hits ?? []);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold mb-6">Search</h1>
      <div className="flex gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run()}
          placeholder="Search services, projects, markets, careers…"
        />
        <Button onClick={run} disabled={loading}>
          <Search className="h-4 w-4 mr-2" /> Search
        </Button>
      </div>
      {hits ? (
        <ul className="mt-8 divide-y">
          {hits.length === 0 ? (
            <li className="py-6 text-zinc-500">No results for &ldquo;{q}&rdquo;.</li>
          ) : (
            hits.map((h, i) => (
              <li key={i} className="py-4">
                <span className="text-xs uppercase tracking-wide text-zinc-400">{KIND_LABEL[h.kind]}</span>
                <Link href={h.href} className="block font-semibold hover:text-red-700">
                  {h.title}
                </Link>
                {h.summary ? <p className="text-sm text-zinc-600 mt-1 line-clamp-2">{h.summary}</p> : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
