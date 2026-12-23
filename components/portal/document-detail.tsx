"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adamsFetch, adamsFetchJson } from "@/lib/adams-harness/client-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ReportPreview } from "./report-preview";

export type Person = { id: string; name: string };
export type DocumentItem = {
  id: string;
  name: string;
  ownerName: string;
  ownerTeamMemberId: string;
  topicArea: string;
  fileType: string;
  folder: string;
  createdAt: string;
  manage: boolean;
  sharedWith?: string[];
  shareToken?: string;
  tags?: string[];
  reportMarkdown?: string;
};

export function DocumentDetail({
  id,
  people,
  close,
  refresh,
}: {
  id: string;
  people: Person[];
  close: () => void;
  refresh: () => void;
}) {
  const path = `/api/documents/${encodeURIComponent(id)}`;
  const [doc, setDoc] = useState<DocumentItem>();
  const [members, setMembers] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Loading...");
  useEffect(() => {
    adamsFetchJson<DocumentItem>(path)
      .then((d) => {
        setDoc(d);
        setMembers(d.sharedWith ?? []);
      })
      .catch((e) => setStatus(e.message));
  }, [path]);
  async function change(patch: (Partial<DocumentItem> & { shareEnabled?: boolean }) | null) {
    if (!patch && !confirm("Permanently delete this document and all its links?")) return;
    setBusy(true);
    try {
      const next = await adamsFetchJson<DocumentItem>(
        path,
        patch ? { method: "PATCH", body: JSON.stringify(patch) } : { method: "DELETE" },
      );
      if (patch) {
        setDoc(next);
        toast.success("Document updated.");
      } else close();
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copy(path: string) {
    try {
      await navigator.clipboard.writeText(location.origin + path);
      toast.success("Link copied.");
    } catch {
      window.prompt("Copy this link", location.origin + path);
    }
  }
  async function download() {
    setBusy(true);
    try {
      const res = await adamsFetch(`${path}?download=1`);
      if (!res.ok) throw new Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await res.blob());
      link.download = res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] || doc!.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      toast.error("Unable to download file.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogTitle className="break-words pr-6">{doc?.name || "Document"}</DialogTitle>
        <DialogDescription>
          {doc ? `${doc.ownerName} / ${doc.topicArea} / ${new Date(doc.createdAt).toLocaleString()}` : status}
        </DialogDescription>
        {doc && (
          <>
            <div className="flex flex-wrap gap-2">
              {!doc.reportMarkdown && (
                <Button disabled={busy} onClick={download}>
                  Download file
                </Button>
              )}
              <Button variant="outline" onClick={() => copy(`/portal/documents?id=${doc.id}`)}>
                Copy internal link
              </Button>
            </div>
            {doc.manage && (
              <fieldset disabled={busy} className="space-y-4">
                <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer font-medium">Details & tags</summary>
                  <form
                    className="mt-3 grid gap-3 text-sm"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = new FormData(e.currentTarget);
                      change({
                        name: String(form.get("name")),
                        topicArea: String(form.get("topic")),
                        tags: String(form.get("tags"))
                          .split(",")
                          .map((t) => t.trim())
                          .filter(Boolean),
                      });
                    }}
                  >
                    <label>
                      Title
                      <Input name="name" defaultValue={doc.name} required />
                    </label>
                    <label>
                      Topic
                      <Input name="topic" defaultValue={doc.topicArea} required />
                    </label>
                    <label>
                      Tags, separated by commas
                      <Input name="tags" defaultValue={doc.tags?.join(", ")} />
                    </label>
                    <Button>Save details</Button>
                  </form>
                </details>
                <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer font-medium">
                    Member access ({doc.sharedWith?.length ?? 0})
                  </summary>
                  <p className="my-2 text-sm">
                    Select people, save access, then send the internal link. Copying a link alone does not
                    grant access.
                  </p>
                  <Input
                    placeholder="Find team members"
                    aria-label="Find team members"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <div className="my-3 max-h-44 overflow-auto">
                    {people
                      .filter(
                        (m) =>
                          m.id !== doc.ownerTeamMemberId &&
                          m.name.toLowerCase().includes(search.toLowerCase()),
                      )
                      .sort((a, b) => Number(members.includes(b.id)) - Number(members.includes(a.id)))
                      .map((m) => (
                        <label key={m.id} className="flex items-center gap-2 py-1">
                          <input
                            type="checkbox"
                            checked={members.includes(m.id)}
                            onChange={(e) =>
                              setMembers(
                                e.target.checked ? [...members, m.id] : members.filter((id) => id !== m.id),
                              )
                            }
                          />
                          {m.name}
                        </label>
                      ))}
                  </div>
                  <Button
                    onClick={() =>
                      change({ sharedWith: members.filter((id) => people.some((m) => m.id === id)) })
                    }
                  >
                    Save member access
                  </Button>
                </details>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {doc.shareToken ? (
                    <>
                      <strong>Anyone with this link can view</strong>
                      <Button variant="outline" onClick={() => copy(`/shared/document/${doc.shareToken}`)}>
                        Copy public link
                      </Button>
                      <Button variant="destructive" onClick={() => change({ shareEnabled: false })}>
                        Revoke link
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (
                          confirm(
                            "Anyone with this public link can read and download the entire document, including financial details. Continue?",
                          )
                        )
                          change({ shareEnabled: true });
                      }}
                    >
                      Enable public link
                    </Button>
                  )}
                  <Button className="ml-auto text-destructive" variant="ghost" onClick={() => change(null)}>
                    Delete
                  </Button>
                </div>
              </fieldset>
            )}
            {doc.reportMarkdown && <ReportPreview title={doc.name} markdown={doc.reportMarkdown} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
