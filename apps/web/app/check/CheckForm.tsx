"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { payAction, type ActionState } from "./actions";

function PayButton({ enabled, action }: { enabled: boolean; action: (form: FormData) => void }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="secondary" formAction={action} disabled={!enabled || pending}
      aria-describedby="pay-hint">
      {pending ? "Paying on testnet…" : "Pay on testnet"}
    </button>
  );
}

/**
 * One field, two actions. Check is a plain GET to /check (shareable URL, works without
 * JavaScript); Pay on testnet posts the same field to the payAction server action.
 */
export function CheckForm({ url, payEnabled, cap }: { url: string; payEnabled: boolean; cap: string }) {
  const [state, action] = useActionState<ActionState, FormData>(payAction, {});
  return (
    <form method="get" action="/check" className="check-form">
      <label htmlFor="url">Endpoint URL</label>
      <div className="pill">
        <input id="url" type="url" name="url" required placeholder="https://api.example.com/paid" defaultValue={url}
          autoComplete="url" spellCheck={false} />
        <button type="submit">Check</button>
      </div>
      <PayButton enabled={payEnabled} action={action} />
      <p id="pay-hint" className="hint meta">
        {payEnabled
          ? `Check reads the 402 challenge and never pays. Pay on testnet pays once from this site's testnet key (at most ${cap} in the endpoint's token), verifies it on-chain and tests replay. The expiry test is CLI only.`
          : "Check reads the 402 challenge and never pays. Paying is turned off on this deployment."}
      </p>
      {state.error && <p className="hint error" role="alert">{state.error}</p>}
    </form>
  );
}
