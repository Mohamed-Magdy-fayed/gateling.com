import { SiteChatWidget } from "@/features/core/chat-widget/site-chat-widget";
import { HydrateClient } from "@/integrations/trpc/server";
import { AttributionCapture } from "./_layout/attribution-capture";
import { PublicFooter } from "./_layout/footer";
import { PublicHeader } from "./_layout/header";
import { PublicLandingMobileTabBar } from "./_layout/mobile-tab-bar";

export default function LandingPagesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <HydrateClient>
      <AttributionCapture />
      <PublicHeader />
      {children}
      <PublicFooter />
      <PublicLandingMobileTabBar />
      <SiteChatWidget />
    </HydrateClient>
  );
}
