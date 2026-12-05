import type { Metadata } from "next";
import { Suspense } from "react";
import { FullLoader } from "@/components/ui/misc";
import { BookingTrackingView } from "./booking-view";

export const metadata: Metadata = {
  title: "Track delivery",
  robots: { index: false, follow: false },
};

export default function BookingTrackingPage() {
  return (
    <Suspense fallback={<FullLoader />}>
      <BookingTrackingView />
    </Suspense>
  );
}
