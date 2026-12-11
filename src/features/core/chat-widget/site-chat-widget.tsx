"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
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
import {
  type BotGuard,
  isBotGuardRejection,
  useBotGuard,
} from "@/features/core/bot-guard/client/use-bot-guard";
import { useTranslation } from "@/features/core/i18n/client";
import { useTRPC } from "@/integrations/trpc/client";
import { trackGaEvent } from "@/lib/ga4";
import { trackPixelEvent } from "@/lib/meta-pixel";
import { cn } from "@/lib/utils";

const POLL_OPEN_MS = 3_000;
const MAX_LENGTH = 2000;
/** Stop showing "typing" this long after sending if no reply has arrived. */
const TYPING_MAX_MS = 30_000;

/**
 * Floating chat that replaced the WhatsApp link. Open to everyone: a signed-in
 * visitor keeps their account thread, an anonymous one gets a cookie thread
 * (and passes a Turnstile check before the first message). The thread is
 * stored in the inbox the admins read, and the in-app agent answers until a
 * teammate takes the chat over.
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
        {open && <ChatThread isAuthenticated={isAuthenticated} />}
      </SheetContent>
    </Sheet>
  );
}

/**
 * The Turnstile slot, mounted only before the first message of an anonymous
 * thread. It hands its guard to the parent through `guardRef`.
 */
function HumanCheck({ guardRef }: { guardRef: RefObject<BotGuard | null> }) {
  const guard = useBotGuard("chat");
  useEffect(() => {
    guardRef.current = guard;
    return () => {
      guardRef.current = null;
    };
  });
  return <div className="relative px-3 pt-3">{guard.widget}</div>;
}

function ChatThread({ isAuthenticated }: { isAuthenticated: boolean }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const bottomRef = useRef<HTMLDivElement>(null);
  const guardRef = useRef<BotGuard | null>(null);

  const thread = useQuery({
    ...trpc.inbox.web.thread.queryOptions(),
    refetchInterval: POLL_OPEN_MS,
  });

  const messages = thread.data?.messages ?? [];
  // An anonymous visitor proves they are human once, before their first message.
  const needsChallenge =
    !isAuthenticated && thread.isSuccess && messages.length === 0;

  const send = useMutation(
    trpc.inbox.web.send.mutationOptions({
      onSuccess: async () => {
        setDraft("");
        setSentAt(Date.now());
        await qc.invalidateQueries({ queryKey: trpc.inbox.web.pathKey() });
      },
      onError: (err) =>
        toast.error(
          isBotGuardRejection(err) && err.message
            ? err.message
            : t("chatWidget.sendFailed"),
        ),
      onSettled: () => guardRef.current?.reset(),
    }),
  );

  // "Typing" lasts from the send until the reply arrives, but never past TYPING_MAX_MS.
  const lastMessageAt = messages.at(-1)?.createdAt.getTime() ?? null;
  const typingSince = sentAt ?? lastMessageAt;
  const awaitingReply = thread.data?.awaitingReply === true;
  const typing =
    awaitingReply && typingSince !== null && now - typingSince < TYPING_MAX_MS;
  useEffect(() => {
    if (!awaitingReply) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [awaitingReply]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when a message arrives or typing starts
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, typing]);

  function submit() {
    const body = draft.trim();
    if (!body || send.isPending) return;
    if (!needsChallenge) {
      send.mutate({ body });
      return;
    }
    const guard = guardRef.current?.getFields();
    if (!guard) {
      toast.error(t("common.botGuard.verificationPending"));
      return;
    }
    send.mutate({ body, ...guard });
  }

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
          {typing && (
            <li className="flex justify-start">
              <div className="max-w-[85%] rounded-lg bg-muted px-3 py-2 text-muted-foreground text-sm">
                {t("chatWidget.typing")}
              </div>
            </li>
          )}
        </ol>
        <div ref={bottomRef} />
      </ScrollArea>
      {needsChallenge && <HumanCheck guardRef={guardRef} />}
      <form
        className="flex gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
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
