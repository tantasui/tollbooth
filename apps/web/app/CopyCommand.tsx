"use client";

import { useState } from "react";

/** A shell command with a copy button. Without JavaScript or clipboard access it is still selectable text. */
export function CopyCommand({ command }: { command: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }
  return (
    <div className="command">
      <code>
        <span className="prompt" aria-hidden="true">$ </span>
        {command}
      </code>
      <button type="button" className="secondary" onClick={copy}>
        {state === "copied" ? "Copied" : state === "failed" ? "Select and copy" : "Copy"}
      </button>
      <span className="visually-hidden" role="status">{state === "copied" ? "Command copied" : ""}</span>
    </div>
  );
}
