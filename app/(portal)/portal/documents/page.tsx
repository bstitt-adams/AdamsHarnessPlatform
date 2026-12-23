"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { FileText, Upload, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DocumentDetail, type DocumentItem, type Person } from "@/components/portal/document-detail";

type Library = { documents: DocumentItem[]; people: Person[]; canReport: boolean; memberId: string };
const empty = { q: "", owner: "", topic: "", from: "", to: "", folder: "" };
const selectStyle = "block h-9 w-full rounded-md border bg-background px-2 text-sm";

export default function DocumentsPage() {
  return (
    <Suspense fallback="Loading documents...">
      <LibraryView />
    </Suspense>
  );
}

function LibraryView() {
  const [filters, setFilters] = useState(empty);
  const [data, setData] = useState<Library>();
  const [topics, setTopics] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const params = useSearchParams();
  const selected = params.get("id");
  const upload = params.has("upload");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("Loading documents...");
  useEffect(() => {
    const c = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams(filters);
      for (const key of ["from", "to"] as const)
        if (filters[key]) {
          const date = new Date(filters[key]);
          if (key === "to") date.setSeconds(59, 999);
          params.set(key, date.toISOString());
        }
      setStatus("Loading documents...");
      adamsFetchJson<Library>(`/api/documents?${params}`, { signal: c.signal })
        .then((result) => {
          if (c.signal.aborted) return;
          setData(result);
          setStatus("");
          setTopics((old) =>
            [...new Set([...old, ...result.documents.map((d) => d.topicArea).filter(Boolean)])].sort(),
          );
        })
        .catch((e) => {
          if (!c.signal.aborted) setStatus(e.message);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [filters, revision]);
  function open(id: string) {
    window.history.replaceState(null, "", id ? `?id=${encodeURIComponent(id)}` : location.pathname);
  }
  async function submit(form: HTMLFormElement) {
    const body = new FormData(form);
    const file = body.get("file") as File;
    if (file.size > 15 * 1024 * 1024) return toast.error("File exceeds 15 MB.");
    body.set("metadata", JSON.stringify({ name: file.name, topicArea: body.get("topic") }));
    setSaving(true);
    try {
      const { id } = await adamsFetchJson<{ id: string }>("/api/documents", { method: "POST", body });
      setFilters(empty);
      setRevision((r) => r + 1);
      open(id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
          <FileText className="h-8 w-8" />
          Documents
        </h1>
        <div className="ml-auto flex flex-wrap gap-2">
          {data?.canReport && (
            <Button asChild variant="outline">
              <Link href="/portal/reports">
                <Sparkles />
                Create report
              </Link>
            </Button>
          )}
          <Button onClick={() => window.history.replaceState(null, "", "?upload=1")}>
            <Upload />
            Upload document
          </Button>
        </div>
      </div>
      <div className="space-y-4 rounded-xl border bg-card p-4">
        <div className="flex items-center gap-2">
          <Search className="size-4" />
          <Input
            aria-label="Search documents"
            placeholder="Search titles, tags, authors or report contents"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
          <Button variant="ghost" onClick={() => setFilters(empty)}>
            Reset
          </Button>
        </div>
        <div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-5">
          <label>
            Owner or subject
            <select
              className={selectStyle}
              value={filters.owner}
              onChange={(e) => setFilters({ ...filters, owner: e.target.value })}
            >
              <option value="">Everyone</option>
              {data?.people.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Topic
            <select
              className={selectStyle}
              value={filters.topic}
              onChange={(e) => setFilters({ ...filters, topic: e.target.value })}
            >
              <option value="">All topics</option>
              {topics.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select
              className={selectStyle}
              value={filters.folder}
              onChange={(e) => setFilters({ ...filters, folder: e.target.value })}
            >
              <option value="">All types</option>
              <option value="reports">Reports</option>
              <option value="internal">Uploads</option>
            </select>
          </label>
          {(["from", "to"] as const).map((k) => (
            <label key={k}>
              Created {k}
              <Input
                type="datetime-local"
                value={filters[k]}
                onChange={(e) => setFilters({ ...filters, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </div>
      {status ? (
        <p role="status">{status}</p>
      ) : !data?.documents.length ? (
        <p className="rounded-lg border border-dashed p-8 text-center">
          No documents found. Try another filter or upload a file.
        </p>
      ) : (
        <div className="overflow-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {["Document", "Owner", "Topic", "Created (local)"].map((t) => (
                  <th key={t} className="p-3">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.documents.map((d) => (
                <tr
                  key={d.id}
                  className="border-t hover:bg-muted/50 cursor-pointer"
                  onClick={() => open(d.id)}
                >
                  <td className="p-3">
                    <button className="text-left font-medium text-primary hover:underline">{d.name}</button>
                    <p className="text-xs text-muted-foreground">
                      {d.folder === "reports" ? "Report" : d.fileType.toUpperCase()} ·{" "}
                      {d.ownerTeamMemberId === data.memberId
                        ? "Mine"
                        : d.manage
                          ? "Admin access"
                          : "Shared with me"}
                    </p>
                  </td>
                  <td className="p-3">{d.ownerName}</td>
                  <td className="p-3">{d.topicArea}</td>
                  <td className="p-3">{new Date(d.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={upload}
        onOpenChange={(value) => {
          if (!value && !saving) open("");
        }}
      >
        <DialogContent>
          <DialogTitle>Upload document</DialogTitle>
          <DialogDescription>
            Private until shared. PDF, JPEG, PNG, TXT, CSV, DOCX, XLSX or PPTX up to 15 MB.
          </DialogDescription>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit(e.currentTarget);
            }}
          >
            <Input
              aria-label="Choose file"
              type="file"
              name="file"
              required
              accept=".pdf,.jpg,.jpeg,.png,.txt,.csv,.docx,.xlsx,.pptx"
            />
            <label className="block text-sm">
              Topic
              <Input list="topics" name="topic" required maxLength={100} placeholder="e.g. Safety" />
            </label>
            <datalist id="topics">
              {topics.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <Button disabled={saving}>{saving ? "Uploading..." : "Upload privately"}</Button>
          </form>
        </DialogContent>
      </Dialog>
      {selected && data && (
        <DocumentDetail
          key={selected}
          id={selected}
          people={data.people}
          close={() => open("")}
          refresh={() => setRevision((r) => r + 1)}
        />
      )}
    </div>
  );
}
