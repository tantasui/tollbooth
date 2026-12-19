import Link from "next/link";

export default function Home() {
  return (
    <>
      <h1>Developer tooling for agent payments on Stellar</h1>
      <p className="lede">
        Tollbooth checks x402 and MPP paid endpoints end to end, and finds those payments on
        Stellar mainnet.
      </p>
      <div className="cards">
        <Link href="/check" className="card">
          <h2>Tester</h2>
          <p>Point it at a paid endpoint; get a scored report of every step of the payment.</p>
        </Link>
        <Link href="/explorer" className="card">
          <h2>Explorer</h2>
          <p>x402 and MPP payments on Stellar, classified with the reasons and a confidence.</p>
        </Link>
      </div>
      <p className="notice">
        Early build: both pages currently render <strong>synthetic sample data</strong> from{" "}
        <code>shared/fixtures/</code>. See the README for what is real and what is mocked.
      </p>
    </>
  );
}
