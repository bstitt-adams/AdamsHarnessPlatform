import type { Metadata } from "next";
import { SiteSearch } from "@/components/site/site-search";

export const metadata: Metadata = {
  title: "Search | Adams Electric",
};

export default function SiteSearchPage() {
  return <SiteSearch />;
}
