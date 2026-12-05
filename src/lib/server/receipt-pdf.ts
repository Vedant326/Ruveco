import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { LISTING_PLANS, RECEIPT_ISSUER } from "@/lib/constants";
import type { PlanReceipt, UserProfile } from "@/lib/types";

// The plan receipt as an A4 PDF, the same file on the website and in the app.
// Built-in PDF fonts only (no font files to ship), so text is limited to Latin letters: other
// scripts are left out, and amounts use "Rs." because these fonts have no rupee sign.

const BRAND = rgb(0.31, 0.04, 0.72); // #4F0BB8
const INK = rgb(0.09, 0.07, 0.16);
const MUTED = rgb(0.42, 0.4, 0.5);
const LINE = rgb(0.89, 0.88, 0.93);
const TINT = rgb(0.96, 0.95, 0.99);
const GREEN = rgb(0.02, 0.47, 0.34);

const W = 595.28;
const H = 841.89;
const M = 48;

/** Keeps only characters the built-in fonts can draw. */
function clean(text: string | null | undefined) {
  return (text ?? "").replace(/[^\x20-\x7E\xA0-\xFF]/g, "").replace(/\s+/g, " ").trim();
}

const IST = { timeZone: "Asia/Kolkata" } as const;
const day = (t: number) => new Intl.DateTimeFormat("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric" }).format(t);
const dayTime = (t: number) =>
  new Intl.DateTimeFormat("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(t) + " IST";
const rupees = (paise: number) => `Rs. ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Splits [text] into lines no wider than [width]. */
function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function receiptPdf(receipt: PlanReceipt, owner: UserProfile): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const receiptNo = receipt.receiptNo ?? receipt.id;
  doc.setTitle(`Ruveco receipt ${receiptNo}`);
  doc.setAuthor(RECEIPT_ISSUER.brand);
  doc.setCreator(RECEIPT_ISSUER.brand);
  const page: PDFPage = doc.addPage([W, H]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const text = (value: string, x: number, y: number, opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const size = opts.size ?? 10;
    const font = opts.font ?? regular;
    const drawX = opts.right ? x - font.widthOfTextAtSize(value, size) : x;
    page.drawText(value, { x: drawX, y, size, font, color: opts.color ?? INK });
  };
  /** A block of lines from [y] down; returns the y below it. */
  const lines = (values: string[], x: number, y: number, width: number, opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) => {
    const size = opts.size ?? 10;
    for (const value of values.filter(Boolean)) {
      for (const line of wrap(value, opts.font ?? regular, size, width)) {
        text(line, x, y, opts);
        y -= size + 4;
      }
    }
    return y;
  };

  // Header band
  page.drawRectangle({ x: 0, y: H - 96, width: W, height: 96, color: BRAND });
  text("RUVECO", M, H - 56, { size: 26, font: bold, color: rgb(1, 1, 1) });
  text("Trip tracking and vehicle booking", M, H - 74, { size: 9, color: rgb(0.86, 0.82, 0.98) });
  text("PAYMENT RECEIPT", W - M, H - 50, { size: 13, font: bold, color: rgb(1, 1, 1), right: true });
  text(receiptNo, W - M, H - 68, { size: 10, color: rgb(0.86, 0.82, 0.98), right: true });

  // From / billed to
  const colW = (W - 2 * M - 24) / 2;
  let y = H - 136;
  text("FROM", M, y, { size: 8, font: bold, color: MUTED });
  text("BILLED TO", M + colW + 24, y, { size: 8, font: bold, color: MUTED });
  y -= 16;
  const issuer = RECEIPT_ISSUER;
  const fromBottom = lines(
    [
      issuer.operator ? `${issuer.brand}, operated by ${clean(issuer.operator)}` : issuer.brand,
      clean(issuer.address),
      issuer.gstin ? `GSTIN: ${clean(issuer.gstin)}` : "",
      issuer.email,
      issuer.website,
    ],
    M,
    y,
    colW,
  );
  const company = clean(owner.companyName);
  const ownerName = clean(owner.displayName);
  const toBottom = lines(
    [company || ownerName || "Ruveco owner", company && ownerName ? ownerName : "", clean(owner.address), owner.phone ? `+91 ${owner.phone}` : "", clean(owner.email)],
    M + colW + 24,
    y,
    colW,
  );
  y = Math.min(fromBottom, toBottom) - 18;

  // Summary strip
  page.drawRectangle({ x: M, y: y - 44, width: W - 2 * M, height: 52, color: TINT, borderColor: LINE, borderWidth: 1 });
  const cells: [string, string][] = [
    ["RECEIPT NO.", receiptNo],
    ["DATE", receipt.paidAt ? day(receipt.paidAt) : "-"],
    ["STATUS", "PAID"],
  ];
  cells.forEach(([label, value], i) => {
    const x = M + 16 + i * ((W - 2 * M) / 3);
    text(label, x, y - 8, { size: 8, font: bold, color: MUTED });
    text(value, x, y - 26, { size: 11, font: bold, color: label === "STATUS" ? GREEN : INK });
  });
  y -= 76;

  // Item table
  const plan = LISTING_PLANS.find((p) => p.id === receipt.planId);
  const amountX = W - M - 12;
  const periodX = M + 250;
  page.drawRectangle({ x: M, y: y - 8, width: W - 2 * M, height: 26, color: TINT });
  text("DESCRIPTION", M + 12, y, { size: 8, font: bold, color: MUTED });
  text("PERIOD", periodX, y, { size: 8, font: bold, color: MUTED });
  text("AMOUNT", amountX, y, { size: 8, font: bold, color: MUTED, right: true });
  y -= 32;
  const days = receipt.startsAt && receipt.activeUntil ? Math.round((receipt.activeUntil - receipt.startsAt) / 86_400_000) : plan?.days;
  text(`${plan?.label ?? receipt.planId} listing plan`, M + 12, y, { size: 11, font: bold });
  text(`${days ?? ""} days of vehicle listing for customers`.trim(), M + 12, y - 15, { size: 9, color: MUTED });
  text(receipt.startsAt ? day(receipt.startsAt) : "-", periodX, y, { size: 10 });
  text(receipt.activeUntil ? `to ${day(receipt.activeUntil)}` : "", periodX, y - 15, { size: 10 });
  text(rupees(receipt.amount), amountX, y, { size: 11, font: bold, right: true });
  y -= 34;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: LINE });
  y -= 24;
  text("Total paid", periodX, y, { size: 12, font: bold });
  text(rupees(receipt.amount), amountX, y, { size: 14, font: bold, color: BRAND, right: true });
  y -= 44;

  // Payment details
  text("PAYMENT DETAILS", M, y, { size: 8, font: bold, color: MUTED });
  y -= 18;
  const rows: [string, string][] = [
    ["Paid on", receipt.paidAt ? dayTime(receipt.paidAt) : "-"],
    ["Payment method", clean(receipt.method) || "Online payment"],
    ["Payment ID", receipt.paymentId ?? "-"],
    ["Order ID", receipt.id],
    ["Processed by", "Razorpay"],
  ];
  for (const [label, value] of rows) {
    text(label, M, y, { color: MUTED });
    text(value, M + 130, y);
    y -= 17;
  }

  // Footer
  const notes = [
    "This is a computer-generated receipt and does not need a signature.",
    issuer.gstin ? "" : "This is a payment receipt, not a tax invoice.",
    `Questions about this payment? Write to ${issuer.email}.`,
  ].filter(Boolean);
  let footY = M + 18 + (notes.length - 1) * 13;
  page.drawLine({ start: { x: M, y: footY + 20 }, end: { x: W - M, y: footY + 20 }, thickness: 1, color: LINE });
  for (const note of notes) {
    text(note, M, footY, { size: 9, color: MUTED });
    footY -= 13;
  }

  return doc.save();
}
