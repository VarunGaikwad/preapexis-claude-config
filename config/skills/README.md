# Skills in this package

Only `frontend-design` ships here. It carries its own `LICENSE.txt` (Apache License 2.0),
which permits redistribution as long as that license file travels with it — it does, unmodified.

## Skills deliberately excluded

The source environment also had these user skills. They are third-party content with **no
license file present in the installed copy**, so this package does not redistribute their
files. This is a licensing limitation, not a technical one — the content itself is fine;
only redistribution by us is not authorized. Install each from its own official source:

| Skill | Install it yourself with | Notes |
|---|---|---|
| `tailwind-design-system` | `npx skills add tailwind-design-system` (then pick the result from `npx skills find tailwind-design-system`) | author metadata says `vercel` |
| `vercel-react-best-practices` | `npx skills add vercel-react-best-practices`, or follow the "Getting Started" section of the skill's own `README.md` if you clone its upstream repo | ships `metadata.json` crediting "Vercel Engineering" |
| `web-design-guidelines` | `npx skills add web-design-guidelines` | author metadata says `vercel` |
| `find-skills` | built into the Skills CLI ecosystem; `npx skills init` or reinstall the base skill set that shipped it | its own `SKILL.md` documents the CLI (`npx skills find/add/update`) and `https://skills.sh/` |
| `grill-me` | `npx skills add grill-me` | ships an `agents/openai.yaml` descriptor for cross-agent use |

None of the above are guesses verified against a pinned release — `npx skills find <name>`
(or browsing https://skills.sh/) is the authoritative way to confirm the exact source and
version before installing, since skill package locations can move. `find-skills`' own
documentation names `vercel-labs/agent-skills` and `ComposioHQ/awesome-claude-skills` as
commonly-used sources if a direct `npx skills add` lookup comes up empty.

### Restoring the optimization after reinstalling a skill

The optimization applied to these skills was editorial, not structural: each `description:`
line in the skill frontmatter was given mutual non-activation redirects so overlapping
skills do not all load at once for the same request. After installing any skill above,
open its `SKILL.md` frontmatter and add a redirect naming the others, matching this pattern
(taken verbatim from `frontend-design`, which does ship in this package):

```yaml
description: Guidance for distinctive, intentional visual design when building new UI or
  reshaping an existing one. ... Use for look-and-feel decisions. Not for token/component-
  library structure (use tailwind-design-system), not for auditing existing UI (use
  web-design-guidelines), not for React render performance (use vercel-react-best-practices).
```

Apply the same "Not for X (use Y)" clause to each reinstalled skill's own description,
pointing at whichever of the others it overlaps with. `config/OPTIMIZATION.md` records the
intended routing table if you need to recheck which skill owns which responsibility.

Nothing in the installer depends on these skills. Installation succeeds without them.
