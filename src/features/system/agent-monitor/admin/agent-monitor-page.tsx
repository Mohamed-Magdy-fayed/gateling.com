"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { ActivityIcon, KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Status, StatusIndicator } from "@/components/ui/status";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { H2, Muted } from "@/components/ui/typography";
import { textDirection } from "@/features/core/chat-widget/text-direction";
import { useTranslation } from "@/features/core/i18n/client";
import { useTRPC } from "@/integrations/trpc/client";
import { withLatinDigits } from "@/lib/intl-locale";
import {
  limitUsedPercent,
  type TowerLayer,
  type TowerRequest,
  type TowerSnapshot,
} from "../lib/snapshot";
import type { RotationResult } from "../server/rotate";

const REFRESH_MS = 3_000;
const EXCERPT_CHARS = 140;

const OFFLINE_KEY = {
  unreachable: "agentMonitor.offlineUnreachable",
  timeout: "agentMonitor.offlineTimeout",
  forbidden: "agentMonitor.offlineForbidden",
  bad_response: "agentMonitor.offlineBadResponse",
} as const;

function isForbidden(error: unknown): boolean {
  return error instanceof TRPCClientError && error.data?.code === "FORBIDDEN";
}

function excerpt(text: string | null | undefined): string {
  if (!text) return "";
  return text.length > EXCERPT_CHARS
    ? `${text.slice(0, EXCERPT_CHARS).trimEnd()}…`
    : text;
}

/**
 * The owner's view of the site AI: live from the agent tower on the PC,
 * through the server so the tower's admin key never reaches the browser.
 */
export function AgentMonitorPage() {
  const { t } = useTranslation();
  const trpc = useTRPC();
  const snapshot = useQuery({
    ...trpc.agentMonitor.snapshot.queryOptions(),
    refetchInterval: REFRESH_MS,
    retry: (failures, error) => !isForbidden(error) && failures < 2,
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <H2 className="flex items-center gap-2">
          <ActivityIcon className="size-5 shrink-0" aria-hidden />
          {t("agentMonitor.title")}
        </H2>
        <Muted className="max-w-prose text-pretty">
          {t("agentMonitor.lead")}
        </Muted>
      </div>

      {snapshot.isPending ? (
        <Skeleton className="h-96 w-full rounded-xl" />
      ) : snapshot.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t("agentMonitor.loadFailed")}</AlertDescription>
        </Alert>
      ) : snapshot.data.state === "not_configured" ? (
        <Card data-testid="agent-monitor-not-configured">
          <CardHeader>
            <CardTitle>{t("agentMonitor.notConfiguredTitle")}</CardTitle>
            <CardDescription className="max-w-prose text-pretty">
              {t("agentMonitor.notConfiguredBody")}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : snapshot.data.state === "offline" ? (
        <Alert variant="destructive" data-testid="agent-monitor-offline">
          <TriangleAlertIcon aria-hidden />
          <AlertTitle>{t("agentMonitor.offlineTitle")}</AlertTitle>
          <AlertDescription>
            {t(OFFLINE_KEY[snapshot.data.reason])}
          </AlertDescription>
        </Alert>
      ) : (
        <SnapshotView snapshot={snapshot.data.snapshot} />
      )}

      {snapshot.data && snapshot.data.state !== "not_configured" ? (
        <RotateKeysCard />
      ) : null}
    </div>
  );
}

const ROTATE_FAILED = {
  unreachable: "agentMonitor.rotateFailedUnreachable",
  timeout: "agentMonitor.rotateFailedTimeout",
  forbidden: "agentMonitor.rotateFailedForbidden",
  rejected: "agentMonitor.rotateFailedRejected",
  save_failed: "agentMonitor.rotateFailedSaveFailed",
} as const;

function RotateKeysCard() {
  const { t } = useTranslation();
  const trpc = useTRPC();
  const rotate = useMutation({
    ...trpc.agentMonitor.rotateKeys.mutationOptions(),
    onSuccess: (result: RotationResult) => {
      if (result.state === "rotated") toast.success(t("agentMonitor.rotated"));
      else if (result.state === "not_configured")
        toast.error(t("agentMonitor.rotateNotConfigured"));
      else toast.error(t(ROTATE_FAILED[result.reason]));
    },
    onError: () => toast.error(t("agentMonitor.loadFailed")),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRoundIcon className="size-4 shrink-0" aria-hidden />
          {t("agentMonitor.keysTitle")}
        </CardTitle>
        <CardDescription className="max-w-prose text-pretty">
          {t("agentMonitor.keysBody")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          variant="outline"
          disabled={rotate.isPending}
          onClick={() => rotate.mutate()}
        >
          {rotate.isPending
            ? t("agentMonitor.rotating")
            : t("agentMonitor.rotate")}
        </Button>
      </CardContent>
    </Card>
  );
}

function SnapshotView({ snapshot }: { snapshot: TowerSnapshot }) {
  const { t } = useTranslation();
  return (
    <>
      {snapshot.server_time ? (
        <Muted>
          {t("agentMonitor.serverTime", { time: snapshot.server_time })}
        </Muted>
      ) : null}
      <TodayStats snapshot={snapshot} />
      <Card>
        <CardHeader>
          <CardTitle>{t("agentMonitor.running")}</CardTitle>
        </CardHeader>
        <CardContent>
          {snapshot.live.length === 0 ? (
            <Muted>{t("agentMonitor.runningEmpty")}</Muted>
          ) : (
            <RequestTable rows={snapshot.live} live />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("agentMonitor.recent")}</CardTitle>
        </CardHeader>
        <CardContent>
          {snapshot.done.length === 0 ? (
            <Muted>{t("agentMonitor.recentEmpty")}</Muted>
          ) : (
            <RequestTable rows={snapshot.done} />
          )}
        </CardContent>
      </Card>
    </>
  );
}

function TodayStats({ snapshot }: { snapshot: TowerSnapshot }) {
  const { t, locale } = useTranslation();
  const number = new Intl.NumberFormat(withLatinDigits(locale));
  const seconds = new Intl.NumberFormat(withLatinDigits(locale), {
    maximumFractionDigits: 1,
  });
  const stats = snapshot.stats;
  const percent = limitUsedPercent(stats);

  const tiles = [
    {
      label: t("agentMonitor.requestsToday"),
      value: number.format(stats.requests_today),
    },
    {
      label: t("agentMonitor.modelCallsToday"),
      value: number.format(stats.model_calls_today),
      note: t("agentMonitor.limitUsed", {
        percent,
        limit: stats.free_daily_limit,
      }),
      warn: percent >= 80,
    },
    {
      label: t("agentMonitor.cacheHits"),
      value: number.format(stats.cache_hits_today),
    },
    {
      label: t("agentMonitor.blocked"),
      value: number.format(stats.blocked_today),
    },
    {
      label: t("agentMonitor.evalsFailed"),
      value: number.format(stats.evals_failed_today),
      warn: stats.evals_failed_today > 0,
    },
    {
      label: t("agentMonitor.avgTime"),
      value: t("agentMonitor.seconds", {
        value: seconds.format(stats.avg_ms_today / 1000),
      }),
    },
  ];

  return (
    <section
      aria-label={t("agentMonitor.today")}
      className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
    >
      {tiles.map((tile) => (
        <Card key={tile.label} size="sm">
          <CardHeader>
            <CardDescription>{tile.label}</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {tile.value}
            </CardTitle>
            {tile.note ? (
              <Muted
                className={
                  tile.warn ? "text-orange-600 dark:text-orange-400" : undefined
                }
              >
                {tile.note}
              </Muted>
            ) : null}
          </CardHeader>
        </Card>
      ))}
    </section>
  );
}

function RequestTable({
  rows,
  live = false,
}: {
  rows: TowerRequest[];
  live?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("agentMonitor.colTime")}</TableHead>
          <TableHead>{t("agentMonitor.colMessage")}</TableHead>
          <TableHead>{t("agentMonitor.colReply")}</TableHead>
          <TableHead>{t("agentMonitor.colStoppedAt")}</TableHead>
          <TableHead className="text-end">
            {t("agentMonitor.colCalls")}
          </TableHead>
          <TableHead>{t("agentMonitor.colChecks")}</TableHead>
          <TableHead className="text-end">
            {t("agentMonitor.colDuration")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <RequestRow key={row.id} row={row} live={live} />
        ))}
      </TableBody>
    </Table>
  );
}

function RequestRow({ row, live }: { row: TowerRequest; live: boolean }) {
  const { t, locale } = useTranslation();
  const [open, setOpen] = useState(false);
  const number = new Intl.NumberFormat(withLatinDigits(locale));
  const seconds = new Intl.NumberFormat(withLatinDigits(locale), {
    maximumFractionDigits: 1,
  });
  const time =
    row.started_at.length >= 19 ? row.started_at.slice(11, 19) : row.started_at;
  const message = excerpt(row.message);
  const reply = excerpt(row.reply);
  const stoppedAt = row.stopped_at ?? row.answered_by ?? row.action ?? "";

  return (
    <>
      <TableRow data-testid="agent-monitor-row">
        <TableCell className="whitespace-nowrap tabular-nums">{time}</TableCell>
        <TableCell
          className="max-w-64 whitespace-normal"
          dir={textDirection(message)}
        >
          {message || t("agentMonitor.noText")}
        </TableCell>
        <TableCell
          className="max-w-72 whitespace-normal"
          dir={textDirection(reply)}
        >
          {reply || t("agentMonitor.noText")}
        </TableCell>
        <TableCell>
          {live ? (
            <Status variant="info">
              <StatusIndicator />
              {row.status}
            </Status>
          ) : stoppedAt ? (
            <Badge variant="outline">{stoppedAt}</Badge>
          ) : (
            t("agentMonitor.noText")
          )}
        </TableCell>
        <TableCell className="text-end tabular-nums">
          {row.model_calls == null
            ? t("agentMonitor.noText")
            : number.format(row.model_calls)}
        </TableCell>
        <TableCell>
          <ChecksBadge evals={row.evals} />
        </TableCell>
        <TableCell className="text-end tabular-nums">
          {t("agentMonitor.seconds", { value: seconds.format(row.ms / 1000) })}
        </TableCell>
      </TableRow>
      {row.layers.length > 0 ? (
        <TableRow>
          <TableCell colSpan={7} className="py-1">
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open
                ? t("agentMonitor.hideLayers")
                : t("agentMonitor.showLayers")}
            </Button>
            {open ? <LayerList layers={row.layers} /> : null}
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

function ChecksBadge({ evals }: { evals: string | null | undefined }) {
  const { t } = useTranslation();
  if (!evals) return <Muted>{t("agentMonitor.checksNone")}</Muted>;
  const failed = /fail/i.test(evals);
  return (
    <Status variant={failed ? "error" : "success"} title={evals}>
      <StatusIndicator />
      {failed ? t("agentMonitor.checksFail") : t("agentMonitor.checksPass")}
    </Status>
  );
}

function LayerList({ layers }: { layers: TowerLayer[] }) {
  return (
    <ol className="mt-2 flex flex-col gap-1 font-mono text-xs" dir="ltr">
      {layers.map((layer, index) => {
        const { layer: name, ...rest } = layer;
        const detail = Object.entries(rest)
          .filter(
            ([, value]) =>
              value !== null && value !== undefined && value !== "",
          )
          .map(
            ([key, value]) =>
              `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`,
          )
          .join(" · ");
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: layers have no id and never reorder
          <li key={index} className="break-words">
            <span className="font-semibold">{name}</span>
            {detail ? (
              <span className="text-muted-foreground"> {detail}</span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
