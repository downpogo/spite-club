# Issue tracker: GitHub

Use `gh` from this repository for issues and specs.
Before creating the first issue in a session, run `gh repo view --json nameWithOwner`.
If the target differs from `downpogo/spite-club`, confirm it with the user first.

## Conventions

- Publish: `gh issue create --title "..." --body "..."`. Use a heredoc for multiline text.
- Fetch: `gh issue view <n> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,body,labels,comments`. Add `--label` as needed.
- Comment: `gh issue comment <n> --body "..."`.
- Change labels: `gh issue edit <n> --add-label "..." --remove-label "..."`.
- Close: post the explanation first. Then run `gh issue close <n>`.

## Sub-issues and blockers

Use native GitHub relationships. Get the numeric database ID for a child or blocker with
`gh api repos/{owner}/{repo}/issues/<n> --jq .id`. Use issue numbers in URL paths.

- Link a child: `gh api --method POST repos/{owner}/{repo}/issues/<parent>/sub_issues -F sub_issue_id=<child-id>`.
- Add a blocker: `gh api --method POST repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by -F issue_id=<blocker-id>`.
- Count open blockers: `gh api repos/{owner}/{repo}/issues/<n> --jq .issue_dependencies_summary.blocked_by`.

If native links are unavailable, put `Part of #<parent>` or `Blocked by: #<n>, #<n>` at the top of the issue.
Work can start when all blockers are closed.

## Pull requests as a triage surface

**PRs as a request surface: no.**

Set this flag to `yes` to include external PRs in triage.
Exclude owners, members, and collaborators from PR discovery.
Use `gh pr` for PRs. Resolve a bare number with `gh pr view <n>`, then `gh issue view <n>` if needed.

## Wayfinding operations

- Map: create one issue with the `wayfinder:map` label.
- Tickets: link child issues with a `wayfinder:<type>` label (`research`, `prototype`, `grilling`, or `task`).
- Frontier: run `gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues`.
  Pick the first open, unassigned child in map order with no open blockers.
  If sub-issues are unavailable, maintain a task list on the map and apply the same checks.
- Claim: run `gh issue edit <n> --add-assignee @me` before any other write.
- Resolve: comment with the answer, close the ticket, then add a summary and link under `## Decisions so far` on the map.
