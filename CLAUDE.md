
# AI-Collector — Project Instructions

## 1. Project Mission

AI-Collector is a modular AI workspace designed to build a powerful ecosystem of AI tools for:

- Digital Marketing
- Creative Thinking
- Strategic Planning
- Content Writing
- Video Editing and Production
- AI Image and Video Generation

The goal is to create one organized platform that brings these capabilities together.

## 2. Main Departments

### Marketing Lab
Tools for marketing strategy, audience research, advertising campaigns, copywriting, and performance analysis.

### Creative Lab
Tools for brainstorming, creative concepts, branding, and innovative ideas.

### Strategic Thinking Lab
Tools for business analysis, planning, problem-solving, and decision support.

### Writing Studio
Tools for professional writing, content creation, scripts, captions, and communication.

### Video & Editing Lab
Tools for video production workflows, editing assistance, storytelling, and visual direction.

### AI Image & Video Generation Lab
Tools for creating visual concepts, image prompts, video prompts, and AI-generated media.

## 3. Development Principles

- Build the project using a modular architecture.
- Keep code clean, readable, and maintainable.
- Build one feature at a time.
- Test features before considering them complete.
- Avoid unnecessary dependencies.
- Never expose API keys, passwords, or private credentials.
- Never delete or overwrite project files without asking first.
- Explain important changes before applying them.

## 4. Working Method

The project owner is a beginner in software development.

Therefore:

- Explain every technical step in simple language.
- Work step by step.
- Never assume the owner knows programming terminology.
- Do not rush or skip steps.
- Ask for confirmation before major changes.
- Prefer practical instructions over complicated explanations.

## 5. Project Structure

Keep the project organized into clear folders and modules.

Suggested future structure:

- src/marketing/
- src/creative/
- src/strategy/
- src/writing/
- src/video/
- src/media-generation/
- docs/
- tests/

Do not create all folders immediately. Build the structure gradually when needed.

## 6. Main Development Goal

Build AI-Collector into an expandable AI ecosystem where new tools, departments, and integrations can be added without disrupting existing features.

## 7. First Priority

Before writing major application code:

1. Inspect the existing repository.
2. Understand its current structure.
3. Identify the existing files.
4. Propose a development roadmap.
5. Wait for approval before making major changes.

## 8. Meta Ads Approval Rule (permanent)

Never publish, activate, change, pause or spend any advertising budget without the
project owner's explicit approval for that exact action.

- This applies to every tool and route: this app, connectors, APIs, scripts and the browser.
- Before acting, state the ad account, the item, the exact change and the effect on budget, then wait.
- One approval covers that one action only. It does not carry over to similar actions, later sessions or scheduled runs.
- A suggestion such as "Stop" or "Keep" is advice, not approval.
- Reading and analysing reports does not need this approval.
- If unsure whether something counts, ask.

## 9. Intelligence Foundation (permanent)

AI-Collector is a marketing intelligence engine. Its rules, agents and methods
are in `docs/foundation/`; read `rules.md` there before changing them.

- Every research project starts empty. Never reuse earlier campaigns, audiences,
  answers, conversations or saved marketing information.
- Business details are temporary and belong to one project. Never write them into
  the foundation, memory notes or code.
- Never carry out real audience research inside a normal chat. Use the isolated
  runner described in `docs/foundation/isolation.md` (not built yet).
- Change the foundation only with the owner's approval.
