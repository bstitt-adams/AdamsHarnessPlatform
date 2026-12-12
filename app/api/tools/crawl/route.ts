import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { promises as dns } from "dns";
import { ApiAuthError, authErrorResponse, requireUser } from "@/lib/auth/server-auth";

// SSRF guard — block private/link-local/metadata targets (incl. the Hermes
// sidecar at 127.0.0.1:8642 and Azure IMDS at 169.254.169.254).
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal"]);
const BLOCKED_HOST_SUFFIXES = [".internal", ".local", ".localhost", ".azurecontainerapps.io"];

function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip === "::") return true;
  if (ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  const v6Mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const v4 = v6Mapped ? v6Mapped[1] : ip;
  const parts = v4.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p))) return true; // non-ipv4 → block
  const [a, b] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / IMDS
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast/reserved/broadcast
  return false;
}

async function assertFetchableUrl(rawUrl: string): Promise<void> {
  const url = new URL(rawUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http(s) URLs are allowed");
  }
  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new Error("This URL is not allowed");
  }
  // Literal IP in the URL
  if (/^[\d.]+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host)) throw new Error("This URL is not allowed");
    return;
  }
  // Resolve and check every address the name points at
  let addrs: string[] = [];
  try {
    addrs = (await dns.lookup(host, { all: true })).map((r) => r.address);
  } catch {
    throw new Error("Could not resolve hostname");
  }
  if (!addrs.length || addrs.some(isPrivateIp)) {
    throw new Error("This URL is not allowed");
  }
}

interface CrawlResult {
  url: string;
  title: string;
  description: string;
  headings: string[];
  links: string[];
  content: string;
  metadata: Record<string, string>;
}

export async function POST(request: NextRequest) {
  try {
    // Authenticated users only — this performs server-side fetches.
    await requireUser(request);
    const body = await request.json();
    const { url, depth = 1, extractType = "all" } = body;

    if (!url || typeof url !== "string") {
      return NextResponse.json(
        { success: false, error: "URL is required" },
        { status: 400 }
      );
    }

    // Validate URL + SSRF blocklist
    try {
      await assertFetchableUrl(url);
    } catch (err) {
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Invalid URL format" },
        { status: 400 }
      );
    }

    // Fetch the webpage
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { success: false, error: `Failed to fetch URL: ${response.status} ${response.statusText}` },
        { status: 400 }
      );
    }

    const html = await response.text();

    // Basic HTML parsing (in production, use a proper parser like cheerio)
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : "";

    const descriptionMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i);
    const description = descriptionMatch ? descriptionMatch[1].trim() : "";

    // Extract headings
    const headingMatches = html.matchAll(/<h[1-6][^>]*>([^<]+)<\/h[1-6]>/gi);
    const headings = Array.from(headingMatches).map(m => m[1].trim()).filter(h => h.length > 0);

    // Extract links
    const linkMatches = html.matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>/gi);
    const links = Array.from(linkMatches)
      .map(m => m[1])
      .filter(link => link.startsWith("http") || link.startsWith("/"))
      .slice(0, 50); // Limit to 50 links

    // Extract text content (remove HTML tags)
    const textContent = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 10000); // Limit content length

    // Use AI to extract structured information
    let aiExtraction = null;
    if (extractType === "ai" || extractType === "all") {
      const apiKey = process.env.OPENAI_API_KEY;
      if (apiKey) {
        try {
          const openai = new OpenAI({ apiKey });
          const aiResponse = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [
              {
                role: "system",
                content: `You are a web content analyzer. Extract key information from the webpage content provided. Return a JSON object with:
- summary: A brief summary of the page (2-3 sentences)
- mainTopics: Array of main topics covered
- keyPoints: Array of key points or facts
- contactInfo: Any contact information found (email, phone, address)
- pricing: Any pricing information found
- callToAction: Main call-to-action on the page`,
              },
              {
                role: "user",
                content: `URL: ${url}\nTitle: ${title}\nDescription: ${description}\n\nContent:\n${textContent.slice(0, 4000)}`,
              },
            ],
            temperature: 0.3,
            response_format: { type: "json_object" },
          });

          const aiContent = aiResponse.choices[0]?.message?.content;
          if (aiContent) {
            aiExtraction = JSON.parse(aiContent);
          }
        } catch (aiError) {
          console.error("AI extraction error:", aiError);
        }
      }
    }

    const result: CrawlResult = {
      url,
      title,
      description,
      headings: headings.slice(0, 20),
      links: links.slice(0, 30),
      content: textContent.slice(0, 5000),
      metadata: {
        contentLength: textContent.length.toString(),
        linksFound: links.length.toString(),
        headingsFound: headings.length.toString(),
      },
    };

    return NextResponse.json({
      success: true,
      result,
      aiExtraction,
      depth,
    });

  } catch (error: any) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    console.error("Crawl error:", error);

    return NextResponse.json(
      { success: false, error: error.message || "Web crawling failed" },
      { status: 500 }
    );
  }
}
