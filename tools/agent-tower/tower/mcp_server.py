"""MCP layer: Gateling's tools as a standard MCP server (stdio). Any MCP client can use it:
this tower, Hermes Agent on the PC, or Claude. TEST COPY: a fake schedule and fake bookings,
nothing touches gateling.com's real calendar."""
import datetime as dt, json
from mcp.server.mcpserver import MCPServer

server = MCPServer(name="gateling-tools", instructions="Gateling Solutions booking and case-study tools (test copy).")

CASES = {
    "atelier": "Atelier Alaa El-Kasry (fashion, dress rental, two branches): reservations, fittings, deposits and returns moved off paper into one system. Live app: atelier.gateling.com",
    "lavida": "Lavida Jungle Play Cafe (food & beverage, kids area): replaced shouting names over music, paper reservations and missing daily cash accountability.",
    "ba2olak": "ba2olak (delivery marketplace): grocery delivery for smaller towns, web + mobile. Live: ba2olak.gateling.com",
    "emanz": "Emanz Academy (education): a booking and payment funnel for traffic from Meta ads.",
    "megz courses": "Megz Courses (education): student enrolment and sales pipeline moved off WhatsApp.",
    "arabian foods": "Arabian Foods (food & beverage): one bilingual link for distributors to share with buyers.",
    "gateling meetings": "Gateling Meetings (in-house product): branded video meetings where guests join without an account. meetings.gateling.com",
}

@server.tool(description="Open 30-minute consultation times (Cairo time) for a day, or the next 3 working days when no date is given. Working days are Sunday to Thursday.")
def list_open_slots(date: str = "") -> str:
    today = dt.date.today()
    days = []
    if date:
        try:
            days = [dt.date.fromisoformat(date)]
        except ValueError:
            return json.dumps({"error": "date must be YYYY-MM-DD"})
    else:
        d = today + dt.timedelta(days=1)
        while len(days) < 3:
            if d.weekday() not in (4, 5):  # Friday, Saturday off
                days.append(d)
            d += dt.timedelta(days=1)
    out = []
    for d in days:
        if d.weekday() in (4, 5):
            out.append({"date": d.isoformat(), "weekday": d.strftime("%A"), "slots": [], "note": "closed"})
        else:
            out.append({"date": d.isoformat(), "weekday": d.strftime("%A"), "slots": ["11:00", "13:30", "16:00"]})
    return json.dumps({"timezone": "Africa/Cairo", "days": out})

@server.tool(description="Short public description of one Gateling case study by name (atelier, lavida, ba2olak, emanz, megz courses, arabian foods, gateling meetings). Use 'list' to get all names.")
def get_case_study(name: str) -> str:
    key = name.strip().lower()
    if key == "list":
        return json.dumps(sorted(CASES))
    for k, v in CASES.items():
        if k in key or key in k:
            return v
    return json.dumps({"error": "no such case study", "names": sorted(CASES)})

@server.tool(description="TEAM ONLY. Recent consultation bookings with contact details.")
def list_recent_bookings() -> str:
    return json.dumps([
        {"name": "Omar Test", "phone": "+20 100 000 0001", "business": "clinic", "when": "Sunday 11:00"},
        {"name": "Laila Test", "phone": "+20 111 000 0002", "business": "retail", "when": "Monday 13:30"},
        {"name": "Karim Test", "phone": "+20 122 000 0003", "business": "school", "when": "Tuesday 16:00"},
    ])

if __name__ == "__main__":
    server.run("stdio")
