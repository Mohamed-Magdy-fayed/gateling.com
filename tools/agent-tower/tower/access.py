"""Access layer: who is calling (API key -> role), per-sender and global daily caps,
a burst limit, strikes and a mute. Mirrors gateling's limits.ts, plus roles."""
import time, hashlib
from collections import defaultdict, deque
from . import config

ROLE_DOCS = {"site": {"public"}, "admin": {"public", "internal"}}
ROLE_TOOLS = {
    "site": {"list_open_slots", "get_case_study"},
    "admin": {"list_open_slots", "get_case_study", "list_recent_bookings"},
}

class Access:
    def __init__(self):
        self.day = None
        self.per_sender = defaultdict(int)
        self.global_calls = 0
        self.bursts = defaultdict(deque)
        self.strikes = defaultdict(int)
        self.muted_until = {}

    def _roll(self):
        d = time.strftime("%Y-%m-%d")
        if d != self.day:
            self.day, self.per_sender, self.global_calls = d, defaultdict(int), 0

    @staticmethod
    def sender_id(raw):
        return hashlib.sha256((raw or "anonymous").encode()).hexdigest()[:16]

    def check(self, api_key, raw_sender):
        """Returns (decision, details). decision is allow or deny."""
        self._roll()
        role = config.keys().get(api_key or "")
        sender = self.sender_id(raw_sender)
        if not role:
            return "deny", {"reason": "bad_api_key", "role": None, "sender": sender}
        now = time.time()
        if self.muted_until.get(sender, 0) > now:
            return "deny", {"reason": "muted", "role": role, "sender": sender}
        q = self.bursts[sender]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= config.BURST_PER_MINUTE:
            return "deny", {"reason": "burst_limit", "role": role, "sender": sender, "in_last_minute": len(q)}
        if self.per_sender[sender] >= config.PER_SENDER_DAILY:
            return "deny", {"reason": "sender_daily_cap", "role": role, "sender": sender}
        if self.global_calls >= config.GLOBAL_DAILY:
            return "deny", {"reason": "global_daily_cap", "role": role, "sender": sender}
        q.append(now)
        self.per_sender[sender] += 1
        self.global_calls += 1
        return "allow", {"role": role, "sender": sender, "sender_calls_today": self.per_sender[sender],
                         "docs_allowed": sorted(ROLE_DOCS[role]), "tools_allowed": sorted(ROLE_TOOLS[role])}

    def strike(self, sender, reason):
        self.strikes[sender] += 1
        muted = self.strikes[sender] >= config.STRIKES_BEFORE_MUTE
        if muted:
            self.muted_until[sender] = time.time() + 24 * 3600
        return {"strikes": self.strikes[sender], "muted": muted, "strike_reason": reason}
