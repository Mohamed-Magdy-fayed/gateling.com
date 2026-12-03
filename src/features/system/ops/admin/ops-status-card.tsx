"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { ActivityIcon, CheckIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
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
import { H3, Muted } from "@/components/ui/typography";
import { useTranslation } from "@/features/core/i18n/client";
import { useTRPC } from "@/integrations/trpc/client";
import { withLatinDigits } from "@/lib/intl-locale";

import { ageParts } from "../lib/age";
import type { OverallState, ServiceState } from "../lib/health";
import type { OpsSourceView } from "../server/service";

const REFRESH_MS = 30_000;

type StatusVariant = "default" | "success" | "error" | "warning" | "info";

const OVERALL: Record<OverallState, { variant: StatusVariant; key: string }> = {
  ok: { variant: "success", key: "ops.overallOk" },
  attention: { variant: "warning", key: "ops.overallAttention" },
  critical: { variant: "error", key: "ops.overallCritical" },
  stale: { variant: "error", key: "ops.overallStale" },
  empty: { variant: "default", key: "ops.overallEmpty" },
};

const SERVICE: Record<ServiceState, { variant: StatusVariant; key: string }> = {
  up: { variant: "success", key: "ops.stateUp" },
  degraded: { variant: "warning", key: "ops.stateDegraded" },
  late: { variant: "warning", key: "ops.stateLate" },
  down: { variant: "error", key: "ops.stateDown" },
  unknown: { variant: "default", key: "ops.stateUnknown" },
};

/** Numbers the Hermes monitor sends today, in the order the owner reads them. */
const KNOWN_METRICS = [
  ["chatsToday", "ops.chatsToday"],
  ["messagesToday", "ops.messagesToday"],
  ["alertsSent", "ops.alertsSent"],
  ["alertsFailed", "ops.alertsFailed"],
] as const;

function isForbidden(error: unknown): boolean {
  return error instanceof TRPCClientError && error.data?.code === "FORBIDDEN";
}

/**
 * The owner's "is my PC okay" panel on /dashboard. Admin only: for anyone
 * else the query is FORBIDDEN and the panel renders nothing.
 */
export function OpsStatusCard() {
  const { t } = useTranslation();
  const trpc = useTRPC();
  const overview = useQuery({
    ...trpc.ops.overview.queryOptions(),
    refetchInterval: REFRESH_MS,
    retry: (failures, error) => !isForbidden(error) && failures < 2,
  });

  if (overview.isError && isForbidden(overview.error)) return null;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="ops-title">
      <div className="flex flex-col gap-1">
        <H3 id="ops-title">{t("ops.title")}</H3>
        <Muted>{t("ops.lead")}</Muted>
      </div>

      {overview.isPending ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : overview.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t("ops.loadFailed")}</AlertDescription>
        </Alert>
      ) : overview.data.sources.length === 0 ? (
        <EmptyState />
      ) : (
        overview.data.sources.map((source) => (
          <SourcePanel
            key={source.slug}
            source={source}
            nowMs={Date.parse(overview.data.now)}
          />
        ))
      )}
    </section>
  );
}

function EmptyState() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("ops.emptyTitle")}</CardTitle>
        <CardDescription className="max-w-prose text-pretty">
          {t("ops.emptyBody")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" render={<Link href="/settings" />}>
          {t("ops.emptyAction")}
        </Button>
      </CardContent>
    </Card>
  );
}

function useRelativeAge() {
  const { locale } = useTranslation();
  const rtf = new Intl.RelativeTimeFormat(withLatinDigits(locale), {
    numeric: "auto",
  });
  return (seconds: number) => {
    const { value, unit } = ageParts(seconds);
    return rtf.format(value, unit);
  };
}

/** Bare duration ("12 minutes") for sentences like "nothing arrived for …". */
function useDuration() {
  const { locale } = useTranslation();
  return (seconds: number) => {
    const { value, unit } = ageParts(seconds);
    return new Intl.NumberFormat(withLatinDigits(locale), {
      style: "unit",
      unit,
      unitDisplay: "long",
    }).format(Math.abs(value));
  };
}

function SourcePanel({
  source,
  nowMs,
}: {
  source: OpsSourceView;
  nowMs: number;
}) {
  const { t, locale } = useTranslation();
  const relativeAge = useRelativeAge();
  const duration = useDuration();
  const overall = OVERALL[source.overall];
  const number = new Intl.NumberFormat(withLatinDigits(locale));

  const extraMetrics = Object.entries(source.metrics).filter(
    ([key]) => !KNOWN_METRICS.some(([known]) => known === key),
  );

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex items-center gap-2">
            <ActivityIcon className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{source.name}</span>
          </CardTitle>
          <CardDescription>
            {source.lastReportAgeSeconds == null
              ? t("ops.neverReported")
              : t("ops.lastReport", {
                  age: relativeAge(source.lastReportAgeSeconds),
                })}
          </CardDescription>
        </div>
        <Status variant={overall.variant} data-testid="ops-overall">
          <StatusIndicator />
          {t(overall.key as never)}
        </Status>
      </CardHeader>

      <CardContent className="flex flex-col gap-6">
        {source.freshness === "stale" && source.lastReportAgeSeconds != null ? (
          <Alert variant="destructive" data-testid="ops-stale">
            <TriangleAlertIcon aria-hidden />
            <AlertTitle>{t("ops.staleTitle")}</AlertTitle>
            <AlertDescription>
              {t("ops.staleBody", {
                age: duration(source.lastReportAgeSeconds),
              })}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-col gap-3">
          <h4 className="font-medium text-sm">{t("ops.numbers")}</h4>
          {Object.keys(source.metrics).length === 0 ? (
            <Muted>{t("ops.noNumbers")}</Muted>
          ) : (
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {KNOWN_METRICS.map(([key, label]) => (
                <Tile
                  key={key}
                  label={t(label)}
                  value={
                    source.metrics[key] == null
                      ? "–"
                      : number.format(source.metrics[key])
                  }
                  alert={
                    key === "alertsFailed" && (source.metrics[key] ?? 0) > 0
                  }
                />
              ))}
              {extraMetrics.map(([key, value]) => (
                <Tile key={key} label={key} value={number.format(value)} />
              ))}
            </dl>
          )}
          {source.templates.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground text-xs">
                {t("ops.templates")}
              </span>
              {source.templates.map((template) => (
                <Badge
                  key={`${template.name}:${template.status}`}
                  variant={
                    template.status.toUpperCase() === "APPROVED"
                      ? "secondary"
                      : "outline"
                  }
                >
                  <span dir="ltr">
                    {template.name}: {template.status}
                  </span>
                </Badge>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-3">
          <h4 className="font-medium text-sm">{t("ops.services")}</h4>
          {source.services.length === 0 ? (
            <Muted>{t("ops.noServices")}</Muted>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("ops.colService")}</TableHead>
                    <TableHead>{t("ops.colStatus")}</TableHead>
                    <TableHead>{t("ops.colLastRun")}</TableHead>
                    <TableHead>{t("ops.colDetail")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {source.services.map((service) => {
                    const state = SERVICE[service.state];
                    return (
                      <TableRow
                        key={service.key}
                        data-testid={`ops-service-${service.key}`}
                      >
                        <TableCell className="font-medium">
                          {service.name}
                        </TableCell>
                        <TableCell>
                          <Status variant={state.variant}>
                            <StatusIndicator />
                            {t(state.key as never)}
                          </Status>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {service.lastRunAt ? (
                            <span
                              className={
                                service.lastRunOk === false
                                  ? "text-destructive"
                                  : undefined
                              }
                            >
                              {relativeAge(
                                (nowMs - Date.parse(service.lastRunAt)) / 1000,
                              )}
                              {service.lastRunOk === false
                                ? ` · ${t("ops.runFailed")}`
                                : ""}
                            </span>
                          ) : (
                            <Muted>{t("ops.noRun")}</Muted>
                          )}
                        </TableCell>
                        <TableCell className="max-w-72 truncate">
                          <span dir="auto">{service.detail ?? ""}</span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

        <Issues source={source} nowMs={nowMs} />
      </CardContent>
    </Card>
  );
}

function Tile({
  label,
  value,
  alert,
}: {
  label: string;
  value: string;
  alert?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border bg-card p-3">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd
        className={`font-semibold text-xl tabular-nums ${alert ? "text-destructive" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

function Issues({ source, nowMs }: { source: OpsSourceView; nowMs: number }) {
  const { t } = useTranslation();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const relativeAge = useRelativeAge();
  const acknowledge = useMutation(
    trpc.ops.acknowledge.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.ops.overview.queryKey(),
        }),
      onError: () => toast.error(t("ops.acknowledgeFailed")),
    }),
  );

  return (
    <div className="flex flex-col gap-3">
      <h4 className="font-medium text-sm">{t("ops.issues")}</h4>
      {source.openIssues.length === 0 ? (
        <Muted>{t("ops.noIssues")}</Muted>
      ) : (
        <ul className="flex flex-col gap-2">
          {source.openIssues.map((issue) => (
            <li
              key={issue.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <span className="flex items-center gap-2">
                  <Badge
                    variant={
                      issue.level === "error" ? "destructive" : "outline"
                    }
                  >
                    {issue.level === "error"
                      ? t("ops.levelError")
                      : t("ops.levelWarn")}
                  </Badge>
                  <span className="text-muted-foreground text-xs">
                    {relativeAge((nowMs - Date.parse(issue.at)) / 1000)}
                  </span>
                </span>
                <span className="text-sm" dir="auto">
                  {issue.message}
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11 sm:min-h-8"
                disabled={acknowledge.isPending}
                onClick={() => acknowledge.mutate({ eventIds: [issue.id] })}
              >
                <CheckIcon aria-hidden />
                {t("ops.acknowledge")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
