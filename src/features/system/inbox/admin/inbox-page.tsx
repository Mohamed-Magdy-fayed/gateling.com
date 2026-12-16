"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { textDirection } from "@/features/core/chat-widget/text-direction";
import { useTranslation } from "@/features/core/i18n/client";
import { useTRPC } from "@/integrations/trpc/client";
import { cn } from "@/lib/utils";

const POLL_LIST_MS = 8_000;
const POLL_THREAD_MS = 4_000;

type OwnerFilter = "all" | "ai" | "human";

function formatStamp(date: Date, locale: string): string {
  return date.toLocaleString(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function InboxPage() {
  const trpc = useTRPC();
  const { t, locale } = useTranslation();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState<OwnerFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const list = useQuery({
    ...trpc.inbox.list.queryOptions({ search: search || undefined, owner }),
    refetchInterval: POLL_LIST_MS,
  });

  const filters: { key: OwnerFilter; label: string }[] = [
    { key: "all", label: t("inbox.filterAll") },
    { key: "ai", label: t("inbox.filterAi") },
    { key: "human", label: t("inbox.filterHuman") },
  ];

  return (
    <div className="flex h-[calc(100dvh-8rem)] min-h-96 flex-col gap-3">
      <header>
        <h1 className="font-semibold text-xl">{t("inbox.title")}</h1>
        <p className="text-muted-foreground text-sm">{t("inbox.lead")}</p>
      </header>
      <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[20rem_1fr]">
        <section
          aria-label={t("inbox.title")}
          className={cn(
            "flex min-h-0 flex-col gap-2 rounded-lg border bg-card p-2",
            selectedId && "hidden md:flex",
          )}
        >
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("inbox.searchPlaceholder")}
            aria-label={t("inbox.searchPlaceholder")}
          />
          <div className="flex gap-1">
            {filters.map((f) => (
              <Button
                key={f.key}
                size="sm"
                variant={owner === f.key ? "default" : "outline"}
                onClick={() => setOwner(f.key)}
              >
                {f.label}
              </Button>
            ))}
          </div>
          <ScrollArea className="flex-1">
            {list.isError && (
              <p className="p-3 text-destructive text-sm">
                {t("inbox.loadFailed")}
              </p>
            )}
            {list.data?.length === 0 && (
              <p className="p-3 text-muted-foreground text-sm">
                {t("inbox.empty")}
              </p>
            )}
            <ul className="flex flex-col">
              {list.data?.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    aria-current={selectedId === c.id}
                    className={cn(
                      "flex w-full flex-col gap-1 rounded-md px-3 py-2 text-start hover:bg-muted",
                      selectedId === c.id && "bg-muted",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-sm">
                        {c.leadName ?? c.contactName ?? t("inbox.unnamed")}
                      </span>
                      {c.unreadCount > 0 && <Badge>{c.unreadCount}</Badge>}
                    </span>
                    <span className="truncate text-muted-foreground text-xs">
                      {c.lastMessagePreview}
                    </span>
                    <span className="flex items-center gap-1">
                      <Badge variant="outline">
                        {c.channel === "whatsapp"
                          ? t("inbox.channelWhatsapp")
                          : t("inbox.channelWeb")}
                      </Badge>
                      <Badge
                        variant={c.owner === "human" ? "default" : "secondary"}
                      >
                        {c.owner === "human"
                          ? t("inbox.filterHuman")
                          : t("inbox.filterAi")}
                      </Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        </section>

        <section
          className={cn(
            "min-h-0 rounded-lg border bg-card",
            !selectedId && "hidden md:block",
          )}
        >
          {selectedId ? (
            <Thread
              key={selectedId}
              conversationId={selectedId}
              onBack={() => setSelectedId(null)}
              onChanged={() =>
                qc.invalidateQueries({ queryKey: trpc.inbox.pathKey() })
              }
              locale={locale}
            />
          ) : (
            <p className="p-6 text-muted-foreground text-sm">
              {t("inbox.pickOne")}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function Thread({
  conversationId,
  onBack,
  onChanged,
  locale,
}: {
  conversationId: string;
  onBack: () => void;
  onChanged: () => void;
  locale: string;
}) {
  const trpc = useTRPC();
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const thread = useQuery({
    ...trpc.inbox.messages.queryOptions({ conversationId }),
    refetchInterval: POLL_THREAD_MS,
  });

  const markRead = useMutation(
    trpc.inbox.markRead.mutationOptions({ onSuccess: onChanged }),
  );
  const unread = thread.data?.conversation.unreadCount ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: clear the badge once per new unread count
  useEffect(() => {
    if (unread > 0) markRead.mutate({ conversationId });
  }, [unread, conversationId]);

  const messageCount = thread.data?.messages.length ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when a message arrives
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messageCount]);

  const reply = useMutation(
    trpc.inbox.reply.mutationOptions({
      onSuccess: () => {
        setDraft("");
        onChanged();
        thread.refetch();
      },
      onError: (error) =>
        toast.error(
          error.message === "WHATSAPP_WINDOW_CLOSED"
            ? t("inbox.windowClosed")
            : t("inbox.sendFailed"),
        ),
    }),
  );
  const setOwner = useMutation(
    trpc.inbox.setOwner.mutationOptions({
      onSuccess: () => {
        onChanged();
        thread.refetch();
      },
    }),
  );

  if (!thread.data) return null;
  const { conversation, messages } = thread.data;
  const isHuman = conversation.owner === "human";
  const senderLabel = {
    customer: t("inbox.senderCustomer"),
    ai: t("inbox.senderAi"),
    admin: t("inbox.senderAdmin"),
  } as const;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
        <div className="min-w-0">
          <Button
            variant="ghost"
            size="sm"
            className="md:hidden"
            onClick={onBack}
          >
            {t("inbox.title")}
          </Button>
          <p className="truncate font-medium">
            {thread.data.leadName ??
              conversation.contactName ??
              t("inbox.unnamed")}
          </p>
          <p
            className="text-muted-foreground text-xs"
            dir="ltr"
            style={{ unicodeBidi: "isolate" }}
          >
            {conversation.waId ? `+${conversation.waId}` : conversation.channel}
          </p>
          <LeadLink
            conversationId={conversation.id}
            leadName={thread.data.leadName}
            onChanged={() => {
              onChanged();
              thread.refetch();
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={isHuman ? "default" : "secondary"}>
            {isHuman ? t("inbox.ownerHuman") : t("inbox.ownerAi")}
          </Badge>
          <Button
            size="sm"
            variant="outline"
            disabled={setOwner.isPending}
            onClick={() =>
              setOwner.mutate({
                conversationId,
                owner: isHuman ? "ai" : "human",
              })
            }
          >
            {isHuman ? t("inbox.handBack") : t("inbox.takeOver")}
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1 p-3">
        <ol className="flex flex-col gap-2">
          {messages.map((m) => {
            const mine = m.direction === "outbound";
            return (
              <li
                key={m.id}
                className={cn("flex", mine ? "justify-end" : "justify-start")}
              >
                <div
                  className={cn(
                    "max-w-[80%] rounded-lg px-3 py-2 text-sm",
                    mine
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground",
                  )}
                >
                  <p
                    dir={textDirection(m.body)}
                    className="whitespace-pre-wrap break-words text-start"
                  >
                    {m.body}
                  </p>
                  <p className="mt-1 text-[0.65rem] opacity-70">
                    {senderLabel[m.sender]} · {formatStamp(m.createdAt, locale)}
                    {m.delivery === "failed" && (
                      <span className="ms-1 font-medium">
                        · {t("inbox.deliveryFailed")}
                      </span>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
        <div ref={bottomRef} />
      </ScrollArea>

      <form
        className="flex flex-col gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const body = draft.trim();
          if (body) reply.mutate({ conversationId, body });
        }}
      >
        {!isHuman && (
          <p className="text-muted-foreground text-xs">
            {t("inbox.takeOverHint")}
          </p>
        )}
        <div className="flex gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("inbox.replyPlaceholder")}
            aria-label={t("inbox.replyPlaceholder")}
            rows={2}
            maxLength={4000}
          />
          <Button type="submit" disabled={reply.isPending || !draft.trim()}>
            {reply.isPending ? t("inbox.sending") : t("inbox.send")}
          </Button>
        </div>
      </form>
    </div>
  );
}

function LeadLink({
  conversationId,
  leadName,
  onChanged,
}: {
  conversationId: string;
  leadName: string | null;
  onChanged: () => void;
}) {
  const trpc = useTRPC();
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const results = useQuery({
    ...trpc.inbox.searchLeads.queryOptions({ query }),
    enabled: open && query.trim().length >= 2,
  });
  const link = useMutation(
    trpc.inbox.linkLead.mutationOptions({
      onSuccess: () => {
        setOpen(false);
        setQuery("");
        onChanged();
      },
    }),
  );

  return (
    <div className="mt-1 flex flex-col gap-1 text-xs">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground">
          {leadName
            ? `${t("inbox.linkedLead")}: ${leadName}`
            : t("inbox.noLead")}
        </span>
        <Button
          size="sm"
          variant="link"
          className="h-auto p-0"
          onClick={() =>
            leadName
              ? link.mutate({ conversationId, leadId: null })
              : setOpen((v) => !v)
          }
        >
          {leadName ? t("inbox.unlink") : t("inbox.linkLead")}
        </Button>
      </div>
      {open && (
        <div className="flex flex-col gap-1">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("inbox.searchLeads")}
            aria-label={t("inbox.searchLeads")}
          />
          <ul className="flex flex-col">
            {results.data?.map((lead) => (
              <li key={lead.id}>
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full justify-start"
                  onClick={() =>
                    link.mutate({ conversationId, leadId: lead.id })
                  }
                >
                  {lead.name}
                  {lead.company ? ` · ${lead.company}` : ""}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
