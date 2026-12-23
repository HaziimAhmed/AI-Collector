# Licensing

**Status: undecided. This repository has no licence yet, on purpose.** Choosing one is
the owner's decision and has not been made. Until a `LICENSE` file is added, all rights
are reserved: people can view and fork the code on GitHub, but have no permission to
use it in other ways.

## The options

| Licence | Others may | Others must | Fits when |
| --- | --- | --- | --- |
| **Apache-2.0** | Use, change and sell it | Keep the notices and say what they changed | You want wide use, with clear patent terms |
| **MIT** | Use, change and sell it | Keep the notice | You want the shortest and best-known text |
| **AGPL-3.0** | Use, change and sell it | Publish the source of their changed version, even when it runs as an online service | You do not want closed commercial copies |
| **None (today)** | View and fork it on GitHub | Ask you first | The project should not be open source |

The first three are approved by the Open Source Initiative. **Suggestion:** Apache-2.0,
because it adds an explicit patent grant and is common in the AI tools around this
project. This is information, not legal advice.

A licence is hard to take back: copies already published under it stay under it.

## Do the packages allow it?

Yes, for each option above. The packages are not part of this repository; npm installs
them. Counted from `apps/web/package-lock.json` on 2026-12-23:

| | Licences |
| --- | --- |
| Shipped in the built app (94) | MIT 77, ISC 12, BSD-3-Clause 2, Apache-2.0 1, 0BSD 1, MIT and ISC 1 |
| All, with development tools (339) | The same families, plus BSD-2-Clause, BlueOak-1.0.0 (`lru-cache`) and CC-BY-4.0 (`caniuse-lite` data); the last two are development tools only |

The engine uses no packages. No other project's source was copied into this repository.

## After the decision

1. Add the exact licence text as `LICENSE`, with the owner's name and the year.
2. Set `"license"` in `package.json` and `apps/web/package.json`.
3. Update this page and the readme.
