import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { Markdown } from "@/lib/markdown";

// Single source: docs/explorer-methodology.md (resolved from apps/web).
const DOC = join(process.cwd(), "../../docs/explorer-methodology.md");

export const metadata = { title: "Explorer methodology · Tollbooth" };

export default function MethodologyPage() {
  return (
    <article className="methodology">
      <p className="meta"><Link href="/explorer">← Explorer</Link></p>
      <Markdown source={readFileSync(DOC, "utf8")} />
    </article>
  );
}
