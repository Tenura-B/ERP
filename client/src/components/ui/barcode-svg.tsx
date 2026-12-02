"use client";

import * as React from "react";

const EAN13_PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
] as const;

const EAN13_L = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
] as const;

const EAN13_G = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
] as const;

const EAN13_R = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
] as const;

// Standard Code 39 patterns (B=bar, S=space, 1=narrow, 2=wide; 9 elements + 1 inter-char narrow space)
const CODE39_MAP: Record<string, string> = {
  "0": "111221211",
  "1": "211211112",
  "2": "112211112",
  "3": "212211111",
  "4": "111221112",
  "5": "211221111",
  "6": "112221111",
  "7": "111211212",
  "8": "211211211",
  "9": "112211211",
  A: "211112112",
  B: "112112112",
  C: "212112111",
  D: "111122112",
  E: "211122111",
  F: "112122111",
  G: "111112212",
  H: "211112211",
  I: "112112211",
  J: "111122211",
  K: "211111122",
  L: "112111122",
  M: "212111121",
  N: "111121122",
  O: "211121121",
  P: "112121121",
  Q: "111111222",
  R: "211111221",
  S: "112111221",
  T: "111121221",
  U: "221111112",
  V: "122111112",
  W: "222111111",
  X: "121121112",
  Y: "221121111",
  Z: "122121111",
  "-": "121111212",
  ".": "221111211",
  " ": "122111211",
  $: "121212111",
  "/": "121211121",
  "+": "121112121",
  "%": "111212121",
  "*": "121121211",
};

function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(code[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(code[12]);
}

function encodeEan13Bits(code: string): string {
  const first = Number(code[0]);
  const parity = EAN13_PARITY[first];
  let bits = "101";
  for (let i = 1; i <= 6; i += 1) {
    const d = Number(code[i]);
    bits += parity[i - 1] === "L" ? EAN13_L[d] : EAN13_G[d];
  }
  bits += "01010";
  for (let i = 7; i <= 12; i += 1) {
    const d = Number(code[i]);
    bits += EAN13_R[d];
  }
  bits += "101";
  return bits;
}

function encodeCode39Bits(raw: string): string {
  const clean = `*${raw.toUpperCase().replace(/[^0-9A-Z\-. $/+%]/g, "-")}*`;
  let bits = "";
  for (let cIdx = 0; cIdx < clean.length; cIdx += 1) {
    const pattern = CODE39_MAP[clean[cIdx]] ?? CODE39_MAP["-"];
    for (let i = 0; i < pattern.length; i += 1) {
      const isBar = i % 2 === 0;
      const width = pattern[i] === "2" ? 2 : 1;
      bits += (isBar ? "1" : "0").repeat(width);
    }
    if (cIdx < clean.length - 1) {
      bits += "0";
    }
  }
  return bits;
}

interface BarRect {
  x: number;
  width: number;
}

function bitsToRects(bits: string): BarRect[] {
  const rects: BarRect[] = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === "1") {
      const start = i;
      while (i < bits.length && bits[i] === "1") i += 1;
      rects.push({ x: start, width: i - start });
    } else {
      i += 1;
    }
  }
  return rects;
}

interface BarcodeSvgProps {
  value: string;
  height?: number;
  className?: string;
  showText?: boolean;
}

/** Render a crisp, scannable EAN-13 (when valid 13 digits) or Code 39 SVG barcode. */
export function BarcodeSvg({
  value,
  height = 44,
  className,
  showText = true,
}: BarcodeSvgProps) {
  const clean = value.trim();
  const isEan = isValidEan13(clean);
  const bits = React.useMemo(
    () => (clean ? (isEan ? encodeEan13Bits(clean) : encodeCode39Bits(clean)) : ""),
    [clean, isEan]
  );
  const rects = React.useMemo(() => bitsToRects(bits), [bits]);

  if (!clean || bits.length === 0) return null;

  const quietZone = 8;
  const totalWidth = bits.length + quietZone * 2;
  const textHeight = showText ? 14 : 0;

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${height + textHeight}`}
      className={className ?? "h-14 w-full"}
      role="img"
      aria-label={`Barcode ${clean}`}
      shapeRendering="crispEdges"
    >
      <rect x={0} y={0} width={totalWidth} height={height + textHeight} fill="#ffffff" />
      {rects.map((r) => (
        <rect
          key={r.x}
          x={quietZone + r.x}
          y={2}
          width={r.width}
          height={height - 4}
          fill="#0f172a"
        />
      ))}
      {showText && (
        <text
          x={totalWidth / 2}
          y={height + 10}
          textAnchor="middle"
          fontSize="10"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          fill="#0f172a"
          letterSpacing={isEan ? "1.2" : "0.6"}
        >
          {clean}
        </text>
      )}
    </svg>
  );
}
