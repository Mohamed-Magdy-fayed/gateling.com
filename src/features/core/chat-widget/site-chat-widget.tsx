"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/features/core/auth/nextjs/components/auth-provider";
import { useTranslation } from "@/features/core/i18n/client";
import { useTRPC } from "@/integrations/trpc/client";
import { trackGaEvent } from "@/lib/ga4";
import { trackPixelEvent } from "@/lib/meta-pixel";
import { cn } from "@/lib/utils";

const POLL_OPEN_MS = 3_000;
const MAX_LENGTH = 2000;

/**
 * Floating chat that replaced the WhatsApp link. Visitors must be signed in:
 * the thread is stored in the same inbox the admins read, and the AI answers
 * until a teammate takes the chat over.
 */
export function SiteChatWidget() {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      trackPixelEvent("Contact", { content_name: "Chat" });
      trackGaEvent("contact", { method: "chat" });
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger
        render={
          <Button
            size="icon-lg"
            aria-label={t("chatWidget.open")}
            className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] end-4 z-40 size-12 rounded-full shadow-lg transition-transform duration-500 hover:scale-110 active:scale-95 md:bottom-4"
          />
        }
      >
        <MessageCircle aria-hidden className="size-6" />
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle>{t("chatWidget.title")}</SheetTitle>
          <SheetDescription>{t("chatWidget.subtitle")}</SheetDescription>
        </SheetHeader>
        {isAuthenticated ? <ChatThread open={open} /> : <SignInPrompt />}
      </SheetContent>
    </Sheet>
  );
}

function SignInPrompt() {
  const { t } = useTranslation();
  const pathname = usePathname();
  return (
    <div className="flex flex-1 flex-col items-start justify-center gap-3 p-6">
      <h3 className="font-semibold text-base">{t("chatWidget.signInTitle")}</h3>
      <p className="text-muted-foreground text-sm">
        {t("chatWidget.signInBody")}
      </p>
      <Button
        nativeButton={false}
        render={
          <Link href={`/sign-in?returnTo=${encodeURIComponent(pathname)}`} />
        }
      >
        {t("chatWidget.signIn")}
      </Button>
    </div>
  );
}

function ChatThread({ open }: { open: boolean }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const thread = useQuery({
    ...trpc.inbox.web.thread.queryOptions(),
    refetchInterval: open ? POLL_OPEN_MS : false,
  });

  const send = useMutation(
    trpc.inbox.web.send.mutationOptions({
      onSuccess: async () => {
        setDraft("");
        await qc.invalidateQueries({ queryKey: trpc.inbox.web.pathKey() });
      },
      onError: () => toast.error(t("chatWidget.sendFailed")),
    }),
  );

  const messages = thread.data?.messages ?? [];
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when a message arrives
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const senderLabel = {
    customer: "",
    ai: t("chatWidget.senderAi"),
    admin: t("chatWidget.senderTeam"),
  } as const;

  return (
    <>
      <ScrollArea className="flex-1 p-4" aria-live="polite">
        <ol className="flex flex-col gap-2">
          <li className="max-w-[85%] rounded-lg bg-muted px-3 py-2 text-sm">
            {t("chatWidget.greeting")}
          </li>
          {messages.map((m) => {
            const mine = m.sender === "customer";
            return (
              <li
                key={m.id}
                className={cn("flex", mine ? "justify-end" : "justify-start")}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-lg px-3 py-2 text-sm",
                    mine
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground",
                  )}
                >
                  {!mine && (
                    <p className="mb-0.5 font-medium text-[0.65rem] opacity-70">
                      {senderLabel[m.sender]}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
        <div ref={bottomRef} />
      </ScrollArea>
      <form
        className="flex gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const body = draft.trim();
          if (body && !send.isPending) send.mutate({ body });
        }}
      >
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={t("chatWidget.placeholder")}
          aria-label={t("chatWidget.placeholder")}
          rows={2}
          maxLength={MAX_LENGTH}
        />
        <Button type="submit" disabled={send.isPending || !draft.trim()}>
          {t("chatWidget.send")}
        </Button>
      </form>
    </>
  );
}
