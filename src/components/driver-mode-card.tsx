"use client";

import { Radio } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { api, errorMessage } from "@/lib/api";
import { cx } from "@/lib/format";

/**
 * Driver Mode on the website: whether it is on, and Turn off. It is turned on in the Ruveco app,
 * which keeps sharing the position with the screen off; a browser cannot.
 */
export function DriverModeCard() {
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const on = profile?.driverMode ?? null;

  const turnOff = async () => {
    setBusy(true);
    try {
      await api("/api/driver-mode", { body: { vehicleId: null } });
      toast.success("Driver mode is off. Your location is no longer shared.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex items-start gap-3">
      <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", on ? "bg-emerald-100 text-emerald-700" : "bg-brand-50 text-brand-600")}>
        <Radio className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">Driver mode: {on ? `ON with ${on.vehicleNumber}` : "OFF"}</p>
        <p className="mt-0.5 text-xs text-muted">
          {on
            ? "Your phone shares where you are about once a minute, so customers nearby can find this vehicle. Only the rough distance is shown to them."
            : "Turn it on in the Ruveco app so customers near you can find your vehicle. The app shares your location while it is on."}
        </p>
      </div>
      {on && (
        <Button size="sm" variant="outline" loading={busy} onClick={turnOff}>
          Turn off
        </Button>
      )}
    </Card>
  );
}
