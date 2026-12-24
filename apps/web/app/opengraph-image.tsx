import { ImageResponse } from "next/og";
import { BARRIER, barrierField, halftone } from "@/lib/dots";

// The link preview for X, Discord, Slack and DoraHacks: the home page's headline and its toll
// barrier, ink on paper. Built once at build time; nothing on it goes stale.
export const alt = "Tollbooth: will an agent get through your paywall? Tests x402 and MPP payments on Stellar.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#1b1a17";
const SUB = "#5e594f";
const PAPER = "#f2efe6";

function barrierSvg(): string {
  const dots = halftone(barrierField, BARRIER.cols, BARRIER.rows, 8);
  const paths = dots.layers
    .map((l) => `<path d="${l.path}" stroke-width="${l.d}"/>`)
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dots.width} ${dots.height}" ` +
    `fill="none" stroke="${INK}" stroke-linecap="round">${paths}</svg>`
  );
}

export default function OpengraphImage() {
  const src = `data:image/svg+xml;utf8,${encodeURIComponent(barrierSvg())}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: PAPER,
          color: INK,
          padding: "52px 80px 44px",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 28, letterSpacing: 1 }}>Tollbooth</div>
          <div style={{ fontSize: 60, lineHeight: 1.1, marginTop: 20, maxWidth: 1000 }}>
            Will an agent get through your paywall?
          </div>
          <div style={{ fontSize: 28, color: SUB, lineHeight: 1.35, marginTop: 18, maxWidth: 960 }}>
            Tests x402 and MPP paid endpoints on Stellar end to end, and finds those payments on chain.
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <img src={src} width={800} height={160} alt="" />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderTop: `2px solid ${INK}`,
              paddingTop: 16,
              fontSize: 24,
              color: SUB,
            }}
          >
            <span>tollbooth.brimble.app</span>
            <span>npx tollbooth-stellar check &lt;url&gt;</span>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
