# Idea: home fitness coach (personal project, parked)

Status: **idea only**, parked from business time (see `../focus.md`, Line C). Captured 2026-11-28.

## Where it comes from

Mohamed uses a Claude-made artifact that rotates him through 4 training modules and links a
YouTube video for each move. It works, but he has to leave the app to watch the videos.

## The idea

- Every move is shown **inside the app** as a generated motion, all in one consistent style. No YouTube.
- In a workout the screen shows the **timer + the move being done right now**.
- A **level adjuster for each set**: switch to an easier or harder version of the move mid-workout,
  so the user can always do the correct form at a level that feels comfortable.
- **Connects over MCP to the user's own AI agent** (Claude or others), which sets up a
  progressive training plan and acts as a personal coach. The app handles the moves, timers and logging;
  the agent handles planning and progression.
- Mohamed has more feature ideas. Add them here as they come up.

## Honest unknowns (to answer before building)

1. **The motions are the hard part.** Generating a clean, consistent animation for "all possible moves"
   (plus easier/harder versions of each) is the biggest risk and cost. Spike this first: can 3–5 moves
   be produced in one style, with level variants, at an acceptable quality and cost?
2. **Who else needs it.** Mohamed is user #1. Use it himself for a few weeks before assuming others want it.
3. **MCP-first means the user needs an AI agent.** Decide whether the app must also work without one.

## First step when it's unparked

The motion spike (unknown 1), done as a `/research` session. Building the app comes later.
