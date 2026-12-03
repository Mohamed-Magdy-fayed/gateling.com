# Hermes → Claude handoff

How Hermes passes work to Claude Code and how the result gets back to Megz.

## Flow

1. **Submit.** Hermes submits a task with `claude-task.sh`, choosing one of two kinds:
   - `code`: a change to a repo that should end up as a PR.
   - `task`: anything else (research, drafting, ops) that produces a written result, not a PR.
2. **Run.** A runner picks up the task and executes it with Claude Code.
3. **Code tasks only.** The runner creates an isolated git worktree on a new branch from
   `origin/main`. Claude does the work there and does not commit or push. The runner then
   runs `npm run typecheck` and `npm run build`; when both pass, it commits, pushes and
   opens a PR to `main`.
4. **Report.** Megz gets the result on WhatsApp: the PR link for code tasks, the written
   summary for other tasks, or the question or failure if the run stopped.

## Status

Runner health and recent runs are visible on the ops dashboard (`/dashboard`) under the
service **"Claude task runner"**.

## Notes

- If a brief is ambiguous or needs a decision from Megz, Claude changes nothing and replies
  with a single `NEEDS_INPUT: <question>` line, which reaches Megz the same way.
- A PR from this flow follows the normal branch flow in `.claude/standards/git.md`: squash-merge
  into `main` once the gates pass.
