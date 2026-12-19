"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { payAction, type ActionState } from "./actions";

function Submit({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="secondary" disabled={disabled || pending}>
      {pending ? "Paying on testnet…" : "Pay on testnet"}
    </button>
  );
}

export function PayForm({ url, enabled, cap }: { url: string; enabled: boolean; cap: string }) {
  const [state, action] = useActionState<ActionState, FormData>(payAction, {});
  return (
    <form action={action} className="pay-form">
      <input type="hidden" name="url" value={url} />
      <Submit disabled={!enabled || !url} />
      <span className="meta">
        {enabled
          ? `Pays once from this site's testnet key (max ${cap} per payment, in the endpoint's token), then verifies on-chain and tests replay. Expiry test: CLI only.`
          : "Paying is disabled on this deployment."}
      </span>
      {state.error && <p className="error">{state.error}</p>}
    </form>
  );
}
