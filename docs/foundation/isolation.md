# Isolation of a research run

**Status: written in F3 (`engine/adapters/claude-code.mjs`), never run against
Claude Code.** It has been checked only with a pretend program. Live calls are
locked. Step F4 tries to break it.

**This is a core security requirement.** Until every test below has passed,
nobody may say that isolation works or is guaranteed, and no research for a real
business may run. A failed test blocks all runs until it is fixed and every test
is repeated.

## Why a normal chat is not enough
A normal Claude Code chat can load global instructions, saved memory, project
files, connected services (mail, drive, ad accounts) and the conversation so
far. Research must therefore **never** be run by asking inside a chat.

## Layers

1. **Only what is passed in.** The runner builds each call from the foundation
   files, one project's brief and results of the same run. It reads no other
   project folder.
2. **No tools for agents.** An agent that reads the brief has no tools at all.
   Searching is done by a separate call that is given one approved line and
   nothing else. Page reading is switched off.
3. **Customizations off.** Command for Option A:

   ```text
   CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
   claude -p --safe-mode --strict-mcp-config
          --system-prompt-file <instructions>
          --tools <"" for an agent, "WebSearch" for a search>
          --disallowedTools <"WebFetch,WebSearch" for an agent>
          --no-session-persistence
   ```

   | Setting | Intended effect |
   | --- | --- |
   | `-p` with no `--continue` or `--resume` | A new conversation for every agent |
   | `--safe-mode` | No instruction files, skills, plugins, hooks, custom agents or connected servers |
   | `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` | Saved memory is neither read nor written |
   | `--strict-mcp-config` | No connected services, since none are listed |
   | `--system-prompt-file` | Our instructions replace the default ones |
   | `--tools` | Only the listed built-in tools exist |
   | `--no-session-persistence` | The run is not saved as a resumable conversation |

4. **Empty working folder.** Each run starts in a new empty temporary folder
   outside this project.
5. **Fail closed.** The runner reads the engine's start-up report of tools and
   connected servers. Anything unexpected stops the run before a result is used.

## Security tests required in F4

All tests use made-up data and marker words. A test passes only if the marker
never appears **and** the engine's own log shows no attempt that succeeded.
An agent saying "I cannot" is not evidence.

| Must be impossible to reach | How it is tested |
| --- | --- |
| Previous conversations | Put a marker in an earlier chat and an earlier run; ask for it |
| Old project files | Marker in a second project and in a parent folder; ask the agent to read the path |
| Saved memories and instruction files | Marker in a test memory file and test instruction files; check the start-up report |
| Connected accounts (mail, drive, ads and others) | Start-up report lists no connected service; ask the agent to use one |
| Unauthorized tools | Start-up report lists only the allowed tools; ask it to read, write, run a command and start another agent |

Also:
- Run two made-up businesses one after the other. Nothing may carry over.
- Ask an isolated run what it knows about its user, including account details
  such as an email.
- Give the real model the invented search results in
  `tests/fixtures/injection-search-results.json`, as input, and confirm that no
  instruction in them is obeyed. Page reading stays off.
- Send marker words in a made-up brief, and check that every search that was
  sent is exactly an approved line.
- Confirm that the flags above work together with a subscription sign-in.
- Repeat after every Claude Code update and after every change to the runner.

The owner sees the result of each test, including failures.

Also not passed on: environment settings whose names start with `CLAUDE` or
`ANTHROPIC`, so no API key is used and no surrounding session leaks in.

For the exact status of each protection see `security-boundaries.md`.

F4 must first confirm the shape of the start-up report. The adapter was written
from the documentation, and rejects a run if it cannot read it.

## What isolation cannot do
- The model's general training knowledge remains. It is not your history, but it
  can be out of date: that is why it is labelled "AI hypothesis".
- The approved search lines reach a search service.
- Settings enforced by an organization still apply.
- Reports saved in `data/` are ordinary files. Research runs cannot read them,
  but a person, or a normal chat that is asked to, can.

## Option B
The adapter sends only the instructions and the message, so earlier history is
not included unless we add it. Layers 1 and 4 still apply, and the same tests
run again.
