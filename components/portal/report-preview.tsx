"use client";

import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ReportPreview({ title, markdown }: { title: string; markdown: string }) {
  const paper = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function pdf() {
    setBusy(true);
    setError(false);
    try {
      const html2pdf = (await import("html2pdf.js")).default;
      await html2pdf()
        .set({
          filename: `${title.replace(/[^\w .-]/g, "_")}.pdf`,
          margin: 12,
          jsPDF: { format: "letter", unit: "mm" },
          enableLinks: false,
          html2canvas: {
            scale: 1.4,
            onclone: (doc: Document) => {
              // Avoid unsupported Tailwind color functions in html2canvas.
              doc.querySelectorAll("link[rel=stylesheet],style").forEach((el) => el.remove());
            },
          },
        })
        .from(paper.current!)
        .save();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <Button variant="outline" disabled={busy} onClick={pdf}>
        <Download />
        {busy ? "Preparing PDF..." : "Download PDF"}
      </Button>
      {error && <p role="alert">PDF export failed. Please try printing from your browser.</p>}
      <article
        ref={paper}
        className="break-words rounded-lg border p-5 text-sm leading-6 [&_h2]:mt-5 [&_h2]:font-semibold [&_p]:mb-2 [&_li]:border-b [&_li]:py-2"
        style={{
          color: "#142944",
          background: "#ffffff",
          fontFamily: "Georgia, serif",
          overflowWrap: "anywhere",
        }}
      >
        <h1 style={{ fontSize: "21px", fontWeight: "bold", marginBottom: 16 }}>{title}</h1>
        <ReactMarkdown skipHtml disallowedElements={["img", "a"]} unwrapDisallowed>
          {markdown}
        </ReactMarkdown>
      </article>
    </div>
  );
}
