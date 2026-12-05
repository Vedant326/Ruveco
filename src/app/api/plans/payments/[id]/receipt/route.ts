import type { NextRequest } from "next/server";
import { ApiError, handle, requireRole } from "@/lib/server/http";
import { receiptFor } from "@/lib/server/plans";
import { receiptPdf } from "@/lib/server/receipt-pdf";

type Ctx = { params: Promise<{ id: string }> };

/** A paid plan's receipt as a PDF download, for its owner only (website and app). */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { session, profile } = await requireRole(req, "owner");
  const { id } = await ctx.params;
  if (!/^order_[A-Za-z0-9]{6,40}$/.test(id)) throw new ApiError(404, "Receipt not found.");

  const receipt = await receiptFor(session.uid, id);
  const pdf = await receiptPdf(receipt, profile);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Ruveco-receipt-${receipt.receiptNo ?? id}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
});
