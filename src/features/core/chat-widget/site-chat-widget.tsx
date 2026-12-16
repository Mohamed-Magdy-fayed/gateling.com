"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, XIcon } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/features/core/auth/nextjs/components/auth-provider";
import {
  type BotGuard,
  isBotGuardRejection,
  useBotGuard,
} from "@/features/core/bot-guard/client/use-bot-guard";
import {
  AdjutantAvatar,
  TeamAvatar,
  VisitorAvatar,
} from "@/features/core/chat-widget/chat-avatars";
import {
  type ChatSender,
  markRuns,
} from "@/features/core/chat-widget/message-runs";
import { textDirection } from "@/features/core/chat-widget/text-direction";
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
 * stored in the inbox the admins read, and the in-app agent (Adjutant)
 * answers until a teammate takes the chat over.
 *
 * The panel is non-modal: no backdrop, no scroll lock, no focus trap, so the
 * page behind stays scrollable and clickable while the chat is open.
 */
export function SiteChatWidget() {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const descriptionId = useId();

  function openChat() {
    setOpen(true);
    trackPixelEvent("Contact", { content_name: "Chat" });
    trackGaEvent("contact", { method: "chat" });
  }

  function closeChat() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  return (
    <>
      <Button
        ref={toggleRef}
        size="icon-lg"
        aria-label={open ? t("chatWidget.close") : t("chatWidget.open")}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? closeChat() : openChat())}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) closeChat();
        }}
        className="fixed end-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 size-12 rounded-full shadow-lg transition-transform duration-500 hover:scale-110 active:scale-95 md:bottom-4"
      >
        {open ? (
          <XIcon aria-hidden className="size-6" />
        ) : (
          <MessageCircle aria-hidden className="size-6" />
        )}
      </Button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-label={t("chatWidget.title")}
          aria-describedby={descriptionId}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              closeChat();
            }
          }}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl",
            "fade-in-0 slide-in-from-bottom-2 animate-in duration-200 motion-reduce:animate-none",
            // Phones: nearly full width, sitting above the floating button
            // (which sits above the bottom tab bar).
            "start-3 end-3 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] h-[min(36rem,calc(100dvh-9.25rem-env(safe-area-inset-bottom)))]",
            // Wider screens: a fixed-width panel on the button's side.
            "sm:start-auto sm:end-4 sm:w-[25rem]",
            "md:bottom-20 md:h-[min(40rem,calc(100dvh-6.5rem))]",
          )}
        >
          <div className="flex items-start gap-3 border-b px-4 py-3">
            <AdjutantAvatar
              className="size-9"
              label={t("chatWidget.senderAi")}
            />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-sm leading-tight">
                {t("chatWidget.senderAi")}
                <span className="font-normal text-muted-foreground">
                  {" · "}
                  {t("chatWidget.assistantRole")}
                </span>
              </h2>
              <p
                id={descriptionId}
                className="mt-0.5 text-muted-foreground text-xs leading-snug"
              >
                {t("chatWidget.subtitle")}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("chatWidget.close")}
              onClick={closeChat}
              className="-me-1.5 shrink-0"
            >
              <XIcon aria-hidden />
            </Button>
          </div>
          <ChatThread isAuthenticated={isAuthenticated} />
        </div>
      )}
    </>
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

type ChatLine = {
  id: string;
  sender: ChatSender;
  body: string;
  typing?: boolean;
};

function SenderAvatar({ sender }: { sender: ChatSender }) {
  if (sender === "ai") return <AdjutantAvatar decorative />;
  if (sender === "admin") return <TeamAvatar />;
  return <VisitorAvatar decorative />;
}

function ChatThread({ isAuthenticated }: { isAuthenticated: boolean }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const guardRef = useRef<BotGuard | null>(null);

  // Focus moves into the message box when the panel opens.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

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
    customer: t("chatWidget.senderYou"),
    ai: t("chatWidget.senderAi"),
    admin: t("chatWidget.senderTeam"),
  } as const;

  // The greeting opens Adjutant's first run; "typing" is only shown while the
  // agent owns the chat, so it continues Adjutant's side too.
  const lines: ChatLine[] = [
    { id: "greeting", sender: "ai", body: t("chatWidget.greeting") },
    ...messages.map(({ id, sender, body }) => ({ id, sender, body })),
    ...(typing
      ? [
          {
            id: "typing",
            sender: "ai" as const,
            body: t("chatWidget.typing"),
            typing: true,
          },
        ]
      : []),
  ];
  const runs = markRuns(lines.map((line) => line.sender));

  return (
    <>
      <ScrollArea className="flex-1 p-4" aria-live="polite">
        <ol className="flex flex-col gap-1">
          {lines.map((line, i) => {
            const mine = line.sender === "customer";
            const { startsRun, endsRun } = runs[i] ?? {
              startsRun: true,
              endsRun: true,
            };
            return (
              <li
                key={line.id}
                data-sender={line.sender}
                data-testid={line.typing ? "chat-typing" : undefined}
                className={cn(
                  "flex items-end gap-2",
                  mine && "flex-row-reverse",
                  startsRun && i > 0 && "mt-2",
                )}
              >
                {endsRun ? (
                  <SenderAvatar sender={line.sender} />
                ) : (
                  <span aria-hidden className="size-7 shrink-0" />
                )}
                <div
                  className={cn(
                    "max-w-[80%] rounded-2xl px-3 py-2 text-sm",
                    mine
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground",
                    endsRun && (mine ? "rounded-ee-sm" : "rounded-es-sm"),
                    line.typing && "text-muted-foreground",
                  )}
                >
                  {startsRun &&
                    (mine ? (
                      <span className="sr-only">
                        {senderLabel[line.sender]}
                      </span>
                    ) : (
                      <p className="mb-0.5 font-medium text-[0.65rem] opacity-70">
                        {senderLabel[line.sender]}
                      </p>
                    ))}
                  <p
                    dir={textDirection(line.body)}
                    className="whitespace-pre-wrap break-words text-start"
                  >
                    {line.body}
                  </p>
                </div>
              </li>
            );
          })}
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
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={t("chatWidget.placeholder")}
          dir="auto"
          aria-label={t("chatWidget.placeholder")}
          rows={2}
          maxLength={MAX_LENGTH}
          className="max-h-32"
        />
        <Button type="submit" disabled={send.isPending || !draft.trim()}>
          {t("chatWidget.send")}
        </Button>
      </form>
    </>
  );
}
