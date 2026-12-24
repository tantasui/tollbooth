import Link from "next/link";
import { assetLabel, expertTx, latestPayment, loadExplorer, units } from "@/lib/explorer";
import { sampleReports } from "@/lib/fixtures";
import { CopyCommand } from "./CopyCommand";
import { Barrier } from "./DotArt";
import { SampleSlip } from "./SampleSlip";

export const dynamic = "force-dynamic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const month = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${month(iso.slice(0, 10))}`;
const amount = (n: number) => units(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

// A real recorded payment (shared/fixtures/check-reports/recorded-x402-stellar-demo-pay.source.md).
const SAMPLE = "recorded-x402-stellar-demo-pay.json";
const DEMO = "https://stellar.org/x402-demo/api/protected/testnet";

// Public endpoints named in their owners' docs; the canary checks the same ones daily (.github/canary.json).
// GET only: the MPP demo needs a POST body, which this form can't send.
const EXAMPLES = [
  {
    name: "Stellar x402 demo",
    testnet: DEMO,
    mainnet: "https://stellar.org/x402-demo/api/protected/mainnet",
  },
  {
    name: "Nirium x402 API",
    testnet: "https://nirium-agent.fly.dev/api/v1/premium/market",
    mainnet: "https://nirium-agent-mainnet.fly.dev/api/v1/premium/market",
  },
];
const checkHref = (url: string) => `/check?url=${encodeURIComponent(url)}`;

/** Mainnet numbers, from the same data /explorer shows. */
async function mainnet() {
  const { stats, payments } = await loadExplorer("pubnet");
  if (!stats || stats.count === 0) return null;
  const days = stats.daily.map((d) => d.day).sort();
  const vol = stats.byAsset[0];
  return {
    count: stats.count,
    payers: stats.uniquePayers,
    payees: stats.uniquePayees,
    volume: vol ? `${amount(vol.volume)}` : null,
    asset: vol ? assetLabel(vol.asset) : null,
    from: days[0] ? month(days[0]) : null,
    to: days.length ? month(days[days.length - 1]) : null,
    latest: latestPayment(payments),
  };
}

export default async function Home() {
  const found = await mainnet();
  const sample = sampleReports().find((r) => r.file === SAMPLE)?.data;
  const payEnabled = Boolean(process.env.TOLLBOOTH_WEB_SECRET);
  const cap = Math.min(Number(process.env.TOLLBOOTH_WEB_MAX ?? "0.01"), 0.05).toString();

  return (
    <>
      <section className="hero" aria-labelledby="title">
        <h1 id="title">Will an agent get through your paywall?</h1>
        <p className="lede">
          Tollbooth checks x402 and MPP paid endpoints on Stellar end to end, the way an agent pays them, and finds
          those payments on chain.
        </p>
        <form method="get" action="/check" className="check-form solo">
          <label htmlFor="url">Endpoint URL</label>
          <div className="pill">
            <input id="url" type="url" name="url" required placeholder="https://api.example.com/paid" autoComplete="url" spellCheck={false} />
            <button type="submit">Check</button>
          </div>
          <p className="hint meta">Check reads the 402 challenge and never pays. Paying on testnet is on the next page.</p>
        </form>
        <p className="examples meta">
          Try an example:{" "}
          {EXAMPLES.map((e, i) => (
            <span key={e.name}>
              {i > 0 && "; "}
              {e.name} on <Link href={checkHref(e.testnet)}>testnet</Link> or{" "}
              <Link href={checkHref(e.mainnet)}>mainnet</Link>
            </span>
          ))}
          .
        </p>
        <p className="or">Or from a terminal, with the npm package:</p>
        <CopyCommand command={`npx tollbooth-stellar check ${DEMO}`} />
      </section>

      <Barrier />

      <section className="how" aria-labelledby="how">
        <div>
          <h2 id="how">How it works</h2>
          <ol className="steps">
            <li>
              <span className="step-no" aria-hidden="true">01</span>
              <div>
                <h3><Link href="/check">Check</Link></h3>
                <p>
                  Asks for the resource without paying and reads the 402 challenge: protocol, version, network, asset,
                  recipient, price, timeout and facilitator. Each one is a line on the report, with what it read.
                </p>
              </div>
            </li>
            <li>
              <span className="step-no" aria-hidden="true">02</span>
              <div>
                <h3>Pay on testnet</h3>
                <p>
                  Pays one request with a capped testnet key, then confirms the paid response, the transfer on chain,
                  and that sending the same payment again is refused.
                </p>
              </div>
            </li>
            <li>
              <span className="step-no" aria-hidden="true">03</span>
              <div>
                <h3><Link href="/explorer">Find it on chain</Link></h3>
                <p>
                  The explorer reads Stellar ledgers and labels x402 and MPP payments, each with its reasons and a
                  confidence.
                </p>
              </div>
            </li>
          </ol>
        </div>
        {sample && (
          <figure className="sample-fig">
            <SampleSlip report={sample} />
            <figcaption className="meta">
              A real run, not an illustration: one 0.01 USDC payment to Stellar&apos;s x402 demo on testnet, made with
              the npm package on {dayLabel(sample.checkedAt)}. The report is printed as the tester wrote it.
            </figcaption>
          </figure>
        )}
      </section>

      {found && (
        <section className="found" aria-labelledby="found">
          <h2 id="found">Found on Stellar mainnet</h2>
          <dl className="headline">
            <div><dt>agent payments</dt><dd>{found.count}</dd></div>
            <div><dt>agent wallets</dt><dd>{found.payers}</dd></div>
            <div><dt>{found.payees === 1 ? "paid API" : "paid APIs"}</dt><dd>{found.payees}</dd></div>
            {found.volume && <div><dt>{found.asset} in total</dt><dd>{found.volume}</dd></div>}
          </dl>
          <p className="meta">
            {found.from && found.to && found.from !== found.to ? `${found.from} to ${found.to}. ` : ""}
            {found.latest && (
              <>
                Latest: {amount(Number(found.latest.amount))} {assetLabel(found.latest.asset)} on{" "}
                {dayLabel(found.latest.closedAt)},{" "}
                <a href={expertTx("pubnet", found.latest.txHash)}>
                  see it on stellar.expert <span aria-hidden="true">↗</span>
                </a>
                .{" "}
              </>
            )}
            Updated every 6 hours. It follows services that publish their payment address, so payments to others
            are missed and the totals are a floor.
          </p>
          <ul className="links">
            <li><Link href="/explorer">Open the explorer</Link></li>
            <li><Link href="/explorer/methodology">How payments are labelled</Link></li>
          </ul>
        </section>
      )}

      <section className="faq" aria-labelledby="faq">
        <h2 id="faq">Questions</h2>
        <details>
          <summary>Does Check spend any money?</summary>
          <p>
            No. It sends requests without a valid payment, reads the 402 challenge, and makes read-only calls to the
            asset contract and the recipient&apos;s account. Paying is a separate button on the report page.{" "}
            {payEnabled
              ? `It pays on testnet only, from this site's own throwaway key, capped at ${cap} USDC.`
              : "It is turned off on this deployment."}
          </p>
        </details>
        <details>
          <summary>Which protocols and networks does it cover?</summary>
          <p>
            x402 (version 2, the <code>exact</code> scheme) and MPP charge and session payments, on Stellar mainnet and
            testnet. Check works on both networks; paying from this site is testnet only. MPP sessions are tested
            against mocks only so far.
          </p>
        </details>
        <details>
          <summary>What are x402 and MPP?</summary>
          <p>
            Two open protocols for paying per HTTP request. The server answers <code>402 Payment Required</code> with a
            price and where to pay; the agent signs a payment, here in USDC on Stellar, and retries the request with
            it attached. An agent can only do that if every field in the challenge is right, which is what Check
            tests.
          </p>
        </details>
        <details>
          <summary>Why might the explorer miss a payment?</summary>
          <p>
            On chain, an x402 payment looks like any USDC transfer whose fee someone else paid. The explorer labels one
            when the payee is a published x402 or MPP service, or when a known facilitator submitted it. Payments to
            services that haven&apos;t published their address are counted as sponsored transfers but not labelled.{" "}
            <Link href="/explorer/methodology">The methodology</Link> lists every case it gets wrong.
          </p>
        </details>
        <details>
          <summary>Is the data live?</summary>
          <p>
            Check is: it runs against the URL you give it, when you give it. The explorer shows a snapshot that a
            scheduled job re-indexes every 6 hours, and the page says when it was recorded.
          </p>
        </details>
        <details>
          <summary>Can I run it myself?</summary>
          <p>
            Yes. It is open source under the MIT license. The tester is on npm as <code>tollbooth-stellar</code>, and
            the explorer is a Rust binary with an HTTP API and an MCP server.{" "}
            <a href="https://github.com/tantasui/tollbooth">Source on GitHub</a>.
          </p>
        </details>
      </section>
    </>
  );
}
