# Feature map

| File | Covers |
| --- | --- |
| [import-routes.md](import-routes.md) | Import GPX files, refuse bad ones, remove and undo |
| [compare-window.md](compare-window.md) | Select a route, move the distance window, read the map and profiles |
| [saved-work.md](saved-work.md) | Reload, session files, exported notes, damaged storage |

## Baseline preconditions

- Launch, Helpers and Doctor in [SKILL.md](../SKILL.md) have passed in this shell.
- Each file starts with `fresh`, so the files run in any order and can be repeated.

## Proof rules

- Check numbers against the GPX file, not against the app.
- A refused file must leave the route list unchanged, not only show a message.
- For saved work, reload the page or read the file. The screen alone does not prove a save.
- Screenshots count only after you have opened them.
