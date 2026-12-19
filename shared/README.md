# shared/

The contract between the tester, the classifier and the web app. Changing anything here
changes all three: update the schema, regenerate, and fix both sides in the same commit.

| Path | What |
|---|---|
| `schemas/*.schema.json` | **Source of truth.** JSON Schema (draft-07) for `CheckReport`, `ClassifiedPayment` and the facilitator registry. |
| `src/types.ts` | TypeScript types **generated** from the schemas (`pnpm gen:types`; CI fails if stale). |
| `src/index.ts` | Ajv validators: `validateCheckReport`, `validateClassifiedPayment`, `validateFacilitatorRegistry`. |
| `../crates/classifier/src/contract.rs` | Rust serde structs, **hand-written**; `crates/classifier/tests/contract.rs` checks them against the fixtures and the schema enums. |
| `facilitators.json` | Known facilitator / relayer / channel-account addresses. |
| `fixtures/` | Offline test data. See `fixtures/README.md`. |

## Conventions

- `network` is a CAIP-2 id: `stellar:pubnet` or `stellar:testnet`.
- `amount` is a decimal integer string in the asset's smallest unit (stroops), never a float.
- `asset` is `native`, `CODE:ISSUER`, or a Soroban token contract address (`C...`).
- Address patterns check StrKey shape only, not the checksum.

## facilitators.json

Starts **empty**. An entry is added only when its address is published at a public source
a reviewer can open. Nothing is added from guesswork or from watching chain traffic alone.

```json
{
  "$schema": "./schemas/facilitators.schema.json",
  "version": 1,
  "networks": {
    "stellar:pubnet": [
      {
        "id": "example-facilitator",
        "name": "Example Facilitator",
        "role": "facilitator",
        "address": "G...56 chars...",
        "source": "https://docs.example.com/x402/stellar#addresses",
        "verified": true,
        "addedAt": "2026-12-19",
        "notes": "optional"
      }
    ],
    "stellar:testnet": []
  }
}
```

| Field | Rule |
|---|---|
| `id` | Unique kebab-case slug. `ClassifiedPayment.facilitator` refers to it. |
| `role` | `facilitator` (verifies and settles x402 payments), `relayer` (submits / fee-bumps transactions for others), `channel-account` (extra source accounts a service uses for parallel submission). |
| `source` | URL where the address is published. Required. |
| `verified` | `true` only after a maintainer has opened `source` and seen this exact address there. Otherwise `false`. |
| `addedAt` | Date the entry was added. |

The classifier may raise confidence to `high` only for `verified: true` entries.
Tests check the file against its schema and for duplicate ids and addresses.
