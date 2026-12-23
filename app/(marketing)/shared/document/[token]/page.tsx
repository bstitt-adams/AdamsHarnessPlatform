"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ReportPreview } from "@/components/portal/report-preview";
import { Button } from "@/components/ui/button";

export default function SharedDocument() {
  const { token } = useParams<{ token: string }>();
  return <Viewer key={token} token={token} />;
}

function Viewer({ token }: { token: string }) {
  const url = `/api/public/documents/${encodeURIComponent(token)}`;
  const [doc, setDoc] = useState<{ name: string; reportMarkdown?: string }>();
  const [status, setStatus] = useState("Opening document...");
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setDoc(await res.json());
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("This link is unavailable. Ask the sender for a new link.");
      });
    return () => controller.abort();
  }, [url]);
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-5 py-28">
      <p className="text-sm font-medium">Adams Electric / Shared document</p>
      {!doc ? (
        <p>{status}</p>
      ) : doc.reportMarkdown ? (
        <ReportPreview title={doc.name} markdown={doc.reportMarkdown} />
      ) : (
        <>
          <h1 className="text-2xl font-bold">{doc.name}</h1>
          <Button asChild>
            <a href={`${url}?download=1`}>Download file</a>
          </Button>
        </>
      )}
    </main>
  );
}
