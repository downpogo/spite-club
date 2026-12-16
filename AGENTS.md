## Agent skills

### Issue tracker

Use GitHub Issues in `downpogo/spite-club`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout with `GLOSSARY.md` and `docs/adr/` at the repository root. See `docs/agents/domain.md`.

### Design workflow

Make every UI change in the `spite-club` Doop canvas first. Get the user's confirmation only for new UI designs or significant visual changes. Do not ask for confirmation for clearly agreed changes or minor adjustments. Keep Doop and the approved implementation in sync.

Follow the canvas style guides, design tokens, and component system. Do not invent visual styles or hardcode design values in UI code. Add or update design tokens when the design needs a new value.

Check every new interface in both dark and light variants. Keep both variants on the same tokens and components.
