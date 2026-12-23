# Working on AI-Collector

1. **Make a branch.** Never commit straight to `main`.
2. **Change one thing at a time.**
3. **Run `npm run check`.** Do not switch off or delete a failing test to make it pass.
4. **After an engine change that alters results,** run `npm run samples` and commit the
   new samples together with the change.
5. **Open a pull request** and fill in its checklist.

Use GitHub's no-reply address for commits, so a personal e-mail address does not
become public:

```powershell
git config user.email "HaziimAhmed@users.noreply.github.com"
```

## Needs the owner's approval first

- Anything in `docs/foundation/`.
- `approvedStage` in `engine/policy.mjs`, or the list of allowed hosts.
- A new package, an outside connection, or anything that costs money.
- Any ad or budget action, each one separately (`CLAUDE.md`, section 8).

There is no licence yet (see [docs/LICENSING.md](docs/LICENSING.md)), so please ask before
sending a contribution. Where things go is explained in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
