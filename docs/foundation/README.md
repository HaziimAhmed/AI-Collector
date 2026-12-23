# Intelligence foundation

The permanent marketing knowledge of AI-Collector. Approved scope: step F1,
documentation. The engine that reads it is in `engine/` (F3).
**No research runs yet: live AI calls are locked until the F4 security tests pass.**

## Permanent and temporary

| Permanent (these files) | Temporary (one project only) |
| --- | --- |
| Rules, agents, methods, platform notes, formats | Business, product, price, budget, locations, customers, goals, reports, results |
| Saved in Git | Kept in `data/projects/<project>/`, which Git ignores |
| Changed only with the owner's approval | Saved only when the owner chooses; deleted when the owner chooses |

Nothing about a particular business may ever be written into this folder.

## What is here

| File | Purpose |
| --- | --- |
| `rules.md` | Rules every agent follows |
| `workflow.md` | Which agent runs when, and how they challenge each other |
| `formats.md` | The brief, what each agent returns, and the final report |
| `isolation.md` | How a research run is kept away from earlier history |
| `security-boundaries.md` | What is tested, what is only assumed, and the known gaps |
| `platform-notes.md` | Dated facts about Meta advertising |
| `agents/` | One instruction file per agent |
| `skills/` | Research and marketing methods the agents use |

## Engine independence

Agent and skill files are plain instructions. They name no model, no Claude Code
feature and no API. The engine in `engine/` puts each call together:

```text
instructions = rules.md + one agent file + the skills that agent lists
message      = this project's brief + the earlier results that agent needs
```

Only the last part, the **adapter**, depends on the engine:

```text
run(instructions, message, webAllowed) -> text
```

| Option | Adapter |
| --- | --- |
| A (now) | Starts an isolated Claude Code run, see `isolation.md` |
| B (later) | Calls an AI service API with a secret key kept outside Git |

Moving from A to B means writing a second adapter. These files, the formats and
the app's report page stay as they are. The model used by each agent is a setting
of the adapter, not part of the agent file.

## Agent file layout

Each file in `agents/` starts with three settings the runner reads:

```text
name: the agent's name
skills: files in skills/ to include
web: yes or no (is it given the approved search results)
```
