"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import { useAuth } from "@/components/auth-provider";
import { FullLoader } from "@/components/ui/misc";
import { TrackingView } from "../../t/[token]/tracking-view";

/**
 * A customer's live tracking of their accepted booking, full screen like the tracking link.
 * Uses the customer's own sign-in; the booking ID is in the URL.
 */
export function BookingTrackingView() {
  const { token } = useParams<{ token: string }>();
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const authToken = useCallback(async () => (await user?.getIdToken()) ?? null, [user]);

  if (loading || !user) return <FullLoader />;
  return <TrackingView endpoint={`/api/bookings/${token}/track`} authToken={authToken} />;
}
