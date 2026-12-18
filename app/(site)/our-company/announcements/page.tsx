import type { Metadata } from "next";
import { getSiteAnnouncements } from "@/lib/site/data";
import { AnnouncementCard } from "@/components/site/page-templates";

export const metadata: Metadata = {
  title: "Announcements | Adams Electric",
  description: "News and announcements from Adams Electric.",
};

export default async function AnnouncementsIndex() {
  const items = await getSiteAnnouncements(50);
  return (
    <div className="max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold">Announcements</h1>
      <ul className="mt-6">
        {items.map((a) => (
          <AnnouncementCard key={a.id} a={a} />
        ))}
        {items.length === 0 && <li className="text-zinc-500">No announcements yet.</li>}
      </ul>
    </div>
  );
}
