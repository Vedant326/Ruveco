import type { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/server/admin";
import { ApiError, handle, loadProfile } from "@/lib/server/http";
import { receiptFor } from "@/lib/server/plans";
import { receiptPdf } from "@/lib/server/receipt-pdf";
import type { UserProfile } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

/** Admin panel: the PDF receipt of any paid plan, as its owner gets it. */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  await requireAdmin(req);
  const { id } = await ctx.params;
  if (!/^order_[A-Za-z0-9]{6,40}$/.test(id)) throw new ApiError(404, "Receipt not found.");
  const ownerId = (await adminDb().doc(`planPayments/${id}`).get()).get("ownerId") as string | undefined;
  if (!ownerId) throw new ApiError(404, "Receipt not found.");

  const receipt = await receiptFor(ownerId, id);
  // Payments are kept after an account is deleted; the receipt then shows no owner details.
  const owner: UserProfile = (await loadProfile(ownerId)) ?? {
    uid: ownerId,
    phone: null,
    email: null,
    displayName: null,
    role: "owner",
    companyName: null,
    profileComplete: false,
    createdAt: 0,
  };
  const pdf = await receiptPdf(receipt, owner);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Ruveco-receipt-${receipt.receiptNo ?? id}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
});
