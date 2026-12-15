"use client";

import { AnchorButton } from "@/components/general/link-button";
import { trackGaEvent } from "@/lib/ga4";
import { trackPixelEvent } from "@/lib/meta-pixel";

/** WhatsApp button that reports the same events as the floating button. */
export function WhatsAppCta({
  href,
  label,
  variant = "outline",
  source = "ar-custom-systems",
}: {
  href: string;
  label: string;
  variant?: "outline" | "default";
  /** Page name reported with the GA event. */
  source?: string;
}) {
  return (
    <AnchorButton
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      variant={variant}
      size="lg"
      className="h-12 w-full px-8 text-base sm:w-auto"
      onClick={() => {
        trackPixelEvent("Contact", { content_name: "WhatsApp" });
        trackGaEvent("contact", {
          method: "whatsapp",
          source,
        });
      }}
    >
      {label}
    </AnchorButton>
  );
}
