import { InboxPage } from "@/features/system/inbox/admin/inbox-page";
import { HydrateClient } from "@/integrations/trpc/server";

export default function ChatsPage() {
  return (
    <HydrateClient>
      <InboxPage />
    </HydrateClient>
  );
}
