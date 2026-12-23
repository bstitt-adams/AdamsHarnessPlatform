"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Send, FileText } from "lucide-react";
import { toast } from "sonner";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";
import { ReportPreview } from "@/components/portal/report-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Message = { role: "user" | "assistant"; content: string };
type Report = { title: string; topicArea: string; markdown: string; subjectMemberIds: string[] };
const endpoint = "/api/reports/chat";

export default function Reports() {
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [person, setPerson] = useState("");
  const [month, setMonth] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState("");
  const [report, setReport] = useState<Report>();
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Checking report access...");
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    adamsFetchJson<{ people: typeof people }>(endpoint)
      .then((data) => {
        setPeople(data.people);
        const id = p.get("person");
        if (id && !data.people.some((m) => m.id === id))
          return setStatus("This person is outside your report scope.");
        setPerson(id || "");
        setMonth(p.get("month") || "");
        if (id) setPrompt("Create an expense report by category for the selected member and month.");
        setStatus("");
      })
      .catch((e) => setStatus(e.message));
  }, []);
  function reset() {
    setMessages([]);
    setReport(undefined);
    setSaved("");
    setPrompt("");
  }
  async function send(text: string) {
    if (!text.trim() || busy) return;
    const next: Message[] = [...messages, { role: "user", content: text.trim() }];
    setBusy(true);
    try {
      const result = await adamsFetchJson<{ reply: string; generateReport?: Report }>(endpoint, {
        method: "POST",
        body: JSON.stringify({ person, month, messages: next.slice(-11) }),
      });
      setMessages([...next, { role: "assistant", content: result.reply || "Report ready." }]);
      if (result.generateReport) {
        setReport(result.generateReport);
        setSaved("");
      }
      setPrompt("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!report) return;
    setBusy(true);
    try {
      const { id } = await adamsFetchJson<{ id: string }>("/api/documents", {
        method: "POST",
        body: JSON.stringify({
          name: report.title,
          topicArea: report.topicArea,
          reportMarkdown: report.markdown,
          subjectMemberIds: report.subjectMemberIds,
        }),
      });
      setSaved(id);
      toast.success("Saved privately in Documents.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Report assistant</h1>
        <Button asChild variant="outline">
          <Link href="/portal/documents">Documents</Link>
        </Button>
      </div>
      {status ? (
        <p role="status">{status}</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(320px,2fr)_3fr]">
          <div className="space-y-4 rounded-xl border bg-card p-5 self-start">
            <h2 className="font-semibold">Receipts & orders</h2>
            <p className="text-sm text-muted-foreground">
              Supervisors see their own orders and receipts shared with them. Admins can report across all
              active members.
            </p>
            <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                Person
                <select
                  className="block h-10 w-full rounded-md border bg-background px-2"
                  value={person}
                  onChange={(e) => {
                    reset();
                    setPerson(e.target.value);
                  }}
                >
                  <option value="">All available people</option>
                  {people.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                Month
                <Input
                  type="month"
                  value={month}
                  onChange={(e) => {
                    reset();
                    setMonth(e.target.value);
                  }}
                />
              </label>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              {["Receipt spend by person", "Spend by category", "Jobsite costs", "Orders by status"].map(
                (text) => (
                  <Button key={text} disabled={busy} variant="outline" size="sm" onClick={() => send(text)}>
                    {text}
                  </Button>
                ),
              )}
            </div>
            <div className="space-y-2 text-sm" aria-live="polite">
              {messages.map((m, i) => (
                <p key={i} className={m.role === "user" ? "ml-6 rounded-lg bg-muted p-3" : "p-2"}>
                  {m.content}
                </p>
              ))}
              {busy && <p>Working...</p>}
            </div>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                send(prompt);
              }}
            >
              <Textarea
                aria-label="Report request"
                placeholder="Show last month's receipts by merchant..."
                maxLength={1500}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={busy}
              />
              <div className="flex justify-between">
                <Button disabled={busy || !prompt.trim()}>
                  <Send />
                  Ask
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={reset}>
                  Start over
                </Button>
              </div>
            </form>
          </div>
          <div className="min-w-0 space-y-3">
            {report ? (
              <>
                {saved ? (
                  <Button asChild>
                    <Link href={`/portal/documents?id=${saved}`}>Open saved report & share</Link>
                  </Button>
                ) : (
                  <Button disabled={busy} onClick={save}>
                    Save to Documents
                  </Button>
                )}
                <ReportPreview title={report.title} markdown={report.markdown} />
              </>
            ) : (
              <div className="grid min-h-64 place-content-center gap-3 rounded-xl border border-dashed p-8 text-muted-foreground">
                <FileText />
                <p>Review your report here before saving or sharing.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
