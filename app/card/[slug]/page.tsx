import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CardView } from "@/components/business-card/card-view";
import { COMPANY_NAME, slugSchema, toPublicCard, type PublicCard } from "@/lib/business-cards/card-rules";
import { getCard } from "@/lib/business-cards/store";

// Cards change when HR edits the sheet or the employee edits their profile.
export const dynamic = "force-dynamic";

async function load(params: Promise<{ slug: string }>): Promise<PublicCard | null> {
  const slug = slugSchema.safeParse((await params).slug);
  if (!slug.success) return null;
  const card = await getCard(slug.data).catch(() => null);
  return card && card.status === "active" ? toPublicCard(card) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const card = await load(params);
  if (!card) return { title: "Card not found", robots: { index: false } };
  const name = `${card.firstName} ${card.lastName}`;
  const description = [card.title, COMPANY_NAME].filter(Boolean).join(" at ");
  return {
    title: name,
    description,
    // A person's contact page is for whoever they hand it to, not for search results.
    robots: { index: false, follow: false },
    openGraph: { title: name, description, type: "profile" },
  };
}

export default async function BusinessCardPage({ params }: { params: Promise<{ slug: string }> }) {
  const card = await load(params);
  if (!card) notFound();
  return <CardView card={card} />;
}
