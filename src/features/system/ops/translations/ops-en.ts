import { dt, type LanguageMessages } from "@/features/core/i18n/lib";

export default {
  ops: {
    title: "PC and services",
    lead: "Live status of the machine that runs your business tools. Refreshes every 30 seconds.",
    loadFailed: "Couldn't load the status. Refresh the page to try again.",

    // ─── Overall state ─────────────────────────────────────────────────────
    overallOk: "All running",
    overallAttention: "Needs attention",
    overallCritical: "Something is down",
    overallStale: "Not reporting",
    overallEmpty: "Waiting for first report",

    lastReport: dt("Last report {age}", {}),
    neverReported: "Never reported",
    staleTitle: "This machine stopped reporting",
    staleBody: dt(
      "Nothing arrived for {age}. The services below show their last known state, so treat them as unknown. Check that the PC is on and the monitor window is open.",
      {},
    ),

    // ─── Services ──────────────────────────────────────────────────────────
    services: "Services",
    colService: "Service",
    colStatus: "Status",
    colLastRun: "Last run",
    colDetail: "Detail",
    stateUp: "Up",
    stateDegraded: "Degraded",
    stateDown: "Down",
    stateLate: "Late",
    stateUnknown: "Unknown",
    runFailed: "Failed",
    noRun: "n/a",
    noServices: "No services reported yet.",

    // ─── Business numbers ──────────────────────────────────────────────────
    numbers: "Today's numbers",
    chatsToday: "Chats today",
    messagesToday: "Messages today",
    alertsSent: "Alerts sent",
    alertsFailed: "Alerts failed",
    templates: "WhatsApp templates",
    noNumbers: "No numbers reported yet.",

    // ─── Issues ────────────────────────────────────────────────────────────
    issues: "Open issues",
    noIssues:
      "Nothing open. Failures close themselves when the service recovers.",
    acknowledge: "Dismiss",
    acknowledgeFailed: "Couldn't dismiss that. Try again.",
    levelError: "Error",
    levelWarn: "Warning",

    // ─── Empty ─────────────────────────────────────────────────────────────
    emptyTitle: "No machine is connected yet",
    emptyBody:
      "Create an API key with the “Ops report” access on the Settings page, then point the PC monitor at /api/ops/report. The first report makes this panel appear.",
    emptyAction: "Open Settings",
  },
} as const satisfies LanguageMessages;
