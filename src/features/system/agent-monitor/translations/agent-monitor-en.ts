import { dt, type LanguageMessages } from "@/features/core/i18n/lib";

export default {
  agentMonitor: {
    title: "AI monitor",
    lead: "What the site's AI is doing right now and how it answered, read live from the agent tower on your PC. Refreshes every 3 seconds.",
    loadFailed: "Couldn't load the monitor. Refresh the page to try again.",

    // ─── Connection ────────────────────────────────────────────────────────
    notConfiguredTitle: "The monitor isn't set up yet",
    notConfiguredBody:
      "Set AGENT_TOWER_URL and AGENT_TOWER_ADMIN_KEY on Vercel (the tower's address and its admin key) to see the tower here.",
    offlineTitle: "The tower isn't answering",
    offlineUnreachable:
      "The site can't reach the tower. Check that the PC is on, the tower is running, and its tunnel is open.",
    offlineTimeout:
      "The tower took too long to answer. It may be busy or the PC may be asleep.",
    offlineForbidden:
      "The tower refused the admin key. Check AGENT_TOWER_ADMIN_KEY on Vercel.",
    offlineBadResponse:
      "The tower answered with something that isn't monitor data. Check AGENT_TOWER_URL.",
    serverTime: dt("Tower time {time}", {}),

    // ─── Today ─────────────────────────────────────────────────────────────
    today: "Today",
    requestsToday: "Requests",
    modelCallsToday: "Model calls",
    limitUsed: dt("{percent:number}% of the free {limit:number} a day", {}),
    cacheHits: "Answered from cache",
    blocked: "Blocked",
    evalsFailed: "Failed checks",
    avgTime: "Average time",
    seconds: dt("{value} s", {}),

    // ─── Requests ──────────────────────────────────────────────────────────
    running: "Running now",
    runningEmpty: "Nothing is running.",
    recent: "Recent requests",
    recentEmpty: "No requests yet today.",
    colTime: "Time",
    colMessage: "Message (masked)",
    colReply: "Reply",
    colStoppedAt: "Ended at",
    colCalls: "Calls",
    colChecks: "Checks",
    colDuration: "Time",
    layers: "Layers",
    showLayers: "Show layers",
    hideLayers: "Hide layers",
    noText: "—",
    checksPass: "Pass",
    checksFail: "Fail",
    checksNone: "None",
  },
} as const satisfies LanguageMessages;
