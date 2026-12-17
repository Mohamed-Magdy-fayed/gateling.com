import { dt, type LanguageMessages } from "@/features/core/i18n/lib";

export default {
  agentMonitor: {
    title: "AI monitor",
    lead: "What the site's AI is doing right now and how it answered, read live from the agent tower on your PC. Refreshes every 3 seconds.",
    loadFailed: "Couldn't load the monitor. Refresh the page to try again.",

    // ─── Connection ────────────────────────────────────────────────────────
    notConfiguredTitle: "The monitor isn't set up yet",
    notConfiguredBody:
      "On the Settings page, set the Agent Tower Address (and switch it on) and the tower's site and admin keys to see the tower here.",
    offlineTitle: "The tower isn't answering",
    offlineUnreachable:
      "The site can't reach the tower. Check that the PC is on, the tower is running, and its tunnel is open.",
    offlineTimeout:
      "The tower took too long to answer. It may be busy or the PC may be asleep.",
    offlineForbidden:
      "The tower refused the admin key. Check the Agent Tower Admin Key on the Settings page.",
    offlineBadResponse:
      "The tower answered with something that isn't monitor data. Check the Agent Tower Address on the Settings page.",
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

    // ─── Keys ──────────────────────────────────────────────────────────────
    keysTitle: "Tower keys",
    keysBody:
      "Replace the site and admin keys with new random ones. The tower keeps only their fingerprints, the site keeps them encrypted, and the old keys keep working for 10 minutes.",
    rotate: "Rotate keys",
    rotating: "Rotating…",
    rotated: "New keys are in place.",
    rotateNotConfigured:
      "Set the tower's address and admin key on the Settings page first.",
    rotateFailedUnreachable:
      "Couldn't reach the tower, so the keys didn't change.",
    rotateFailedTimeout: "The tower took too long, so the keys didn't change.",
    rotateFailedForbidden:
      "The tower refused the current admin key, so the keys didn't change.",
    rotateFailedRejected:
      "The tower refused the new keys, so they didn't change. It may need the latest tower update.",
    rotateFailedSaveFailed:
      "The tower took the new keys but the site couldn't save them. Rotate again within 10 minutes.",
  },
} as const satisfies LanguageMessages;
