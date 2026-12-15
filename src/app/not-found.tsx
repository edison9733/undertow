import type { Metadata } from "next";
import Link from "next/link";
import { SearchBox } from "@/components/home/SearchBox";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="container page">
      <header className="page-head">
        <p className="eyebrow">Not found</p>
        <h1>There is no page here</h1>
        <p className="lede">Check a token instead: paste a mint, a pool address or a ticker.</p>
      </header>
      <div className="nf-search">
        <SearchBox compact />
      </div>
      <p>
        <Link href="/workbench">Back to the home page</Link>
      </p>
    </div>
  );
}
