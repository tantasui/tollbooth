import Link from "next/link";
import { assetLabel, loadExplorer, units } from "@/lib/explorer";

export const dynamic = "force-dynamic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const month = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

/** One true sentence about mainnet, from the same data /explorer shows. */
async function mainnetFinding(): Promise<string | null> {
  const { stats } = await loadExplorer("pubnet");
  if (!stats) return null;
  if (stats.count === 0) return "On Stellar mainnet the explorer has found no x402 or MPP payments in the range it read.";
  const days = stats.daily.map((d) => d.day).sort();
  const [from, to] = [days[0], days[days.length - 1]];
  const span = !from ? "" : from.slice(0, 4) === to.slice(0, 4)
    ? `, ${month(from).split(" ")[0]} to ${month(to)}`
    : `, ${month(from)} to ${month(to)}`;
  const vol = stats.byAsset[0];
  const volume = vol ? `, ${units(vol.volume).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${assetLabel(vol.asset)} in total` : "";
  const agents = stats.uniquePayers === 1 ? "1 agent wallet" : `${stats.uniquePayers} agent wallets`;
  const apis = stats.uniquePayees === 1 ? "1 paid API" : `${stats.uniquePayees} paid APIs`;
  return `${stats.count} agent payments found on Stellar mainnet: ${agents} paying ${apis}${span}${volume}.`;
}

export default async function Home() {
  const finding = await mainnetFinding();
  return (
    <>
      <h1>Will an agent get through your paywall?</h1>
      <p className="lede">
        Tollbooth checks x402 and MPP paid endpoints on Stellar end to end, the way an agent pays them, and finds
        those payments on chain.
      </p>
      <form method="get" action="/check" className="check-form solo">
        <label htmlFor="url">Endpoint URL</label>
        <input id="url" type="url" name="url" required placeholder="https://api.example.com/paid" autoComplete="url" spellCheck={false} />
        <button type="submit">Check</button>
        <p className="hint meta">Check reads the 402 challenge and never pays. Paying on testnet is on the next page.</p>
      </form>

      {finding && (
        <section className="finding" aria-labelledby="finding">
          <h2 id="finding" className="big">{finding}</h2>
          <p className="meta">
            From recorded runs, not live. It follows services that publish their payment address, so payments to
            others are missed. Every label comes with its reasons and a confidence.
          </p>
          <ul className="links">
            <li><Link href="/explorer">Open the explorer</Link></li>
            <li><Link href="/explorer/methodology">How payments are labelled</Link></li>
          </ul>
        </section>
      )}
    </>
  );
}
