import type { Check, CheckStatus } from "@tollbooth/shared";

/** Collects checks in order. Check ids are stable; docs/checks.md lists them. */
export class Checks {
  readonly list: Check[] = [];

  add(id: string, title: string, status: CheckStatus, detail: string, evidence?: Record<string, unknown>): Check {
    const c: Check = { id, title, status, detail, ...(evidence ? { evidence } : {}) };
    this.list.push(c);
    return c;
  }
  pass(id: string, title: string, detail: string, evidence?: Record<string, unknown>) {
    return this.add(id, title, "pass", detail, evidence);
  }
  warn(id: string, title: string, detail: string, evidence?: Record<string, unknown>) {
    return this.add(id, title, "warn", detail, evidence);
  }
  fail(id: string, title: string, detail: string, evidence?: Record<string, unknown>) {
    return this.add(id, title, "fail", detail, evidence);
  }
  skip(id: string, title: string, detail: string, evidence?: Record<string, unknown>) {
    return this.add(id, title, "skip", detail, evidence);
  }
  /** Adds a check whose status is decided by a boolean. */
  expect(ok: boolean, id: string, title: string, okDetail: string, badDetail: string, evidence?: Record<string, unknown>) {
    return this.add(id, title, ok ? "pass" : "fail", ok ? okDetail : badDetail, evidence);
  }
  has(id: string): Check | undefined {
    return this.list.find((c) => c.id === id);
  }
  get failed(): boolean {
    return this.list.some((c) => c.status === "fail");
  }
}

export const errMsg = (e: unknown): string => {
  if (!(e instanceof Error)) return String(e);
  const cause = (e as { cause?: { code?: string; message?: string } }).cause;
  const extra = cause?.code ?? cause?.message;
  return extra && !e.message.includes(extra) ? `${e.message} (${extra})` : e.message;
};

export async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t0 = performance.now();
  const value = await fn();
  return { value, ms: Math.round(performance.now() - t0) };
}
