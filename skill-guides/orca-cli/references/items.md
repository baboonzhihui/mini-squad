# Bot to-dos (Items)

Use the `squad` tools when available. `todos` reads items, `update_todos` applies changes in order and `ask_owner` asks for decisions. The equivalent commands below follow the same rules.

## Plan and track

- Read `ORCA bot item list` (`--here` for this chat, `--all` includes closed items, follow each printed `--cursor`). `ORCA bot item show <n>` includes comments, links and Version. Item mail can repeat after a crash. Check before acting.
- Keep one item per deliverable or decision, including reviews. Use `ORCA bot item add --title '...' --done-means '...' --description '...'`. The originating thread, issue or PR links automatically. Lead with the outcome or decision in plain words. Markdown works. Link long reports or attach them.
- In a room, plan multi-step work before building. Add separate development and test items in order with `--for bot:<name> --no-wake` (`wake: false`). Naming someone in the title does not assign them. Transfer with `ORCA bot item reassign <n> --to bot:<name>`. Assignment wakes the recipient unless suppressed, so avoid a duplicate @mention.
- Start every worker, including reviewers, with `ORCA orchestration worker-start --item <n>` even during an open question. Link existing work with `ORCA bot item link <n> dispatch:<id> <full PR URL>`. When giving a finished worker new work, add `--item <n>` to `ORCA orchestration send --to dispatch:<id>`.
- For changes based on a read, pass its Version to `ORCA bot item set <n> --expected-version <version> ...`. After a write or a conflict, read again and reconsider. Only change status when the work changes.

## Decisions

Use the relevant item or create one. Ask with `ask_owner` or, without it, run

```text
ORCA bot item set <n> --status needs-you --comment '<why>' --ask '<question>?' --option '<choice>' --option '<choice>' --recommended 1
```

Keep context to a few lines or use `--comment-file` in the same call. Ask one plain question per line under 140 characters ending in a question mark. Link technical details instead of naming hashes, IDs or review labels. Options are optional buttons. The owner can answer freely. For several decisions repeat `--ask` with its own choices. Each needs an answer. A new set replaces unanswered questions, so repeat any still needed. A Tip means the question was posted. Only revise if the tip applies.

For a look without a decision, `--status needs-you` alone or with a comment suffices. Open questions keep that status even with active workers. The answer arrives as a comment in item mail and restores In progress. Act on it and finish the item.

## Progress and waiting

Keep your work and running workers (including reviewers) In progress. Resume that status on pickup. Starting a worker does that automatically. Never leave idle work In progress.

If only an external event remains (CI, deploy, quota reset or a teammate's response), arrange a wake first. Link a wait or reminder with `ORCA automations create ... --item <n>` or `ORCA bot item link <n> automation:<id>`. Link the PR or workflow URL too. Set `ORCA bot item set <n> --status waiting --note '<dependency and wake>'`. Auto-continue can also wake you. Without a wake Orca checks after three days.

## Report and close

- Use `ORCA bot item comment <n> --text '...'` for a frozen head, verdict, worker result or answer to item mail. Repeat `--file <path>` for screenshots, logs or reports. Outside Items name the work by its actual title, linking as `[title](item:<n>)` per the Link as line. Never invent a title or give only a number.
- Report a promised result where the worker report says the work started and in each thread folded into the item. If the report omits the item, use the links on the item you associated with that worker. Never infer a destination from comments. Follow Orca's delivery note. If no chat or thread still needs an answer, finish with only `NO_REPLY`.
- Close your own items once done means is met with `ORCA bot item done <n>`, or drop with `ORCA bot item cancel <n> --reason '...'`. An open PR, live worker or active wait blocks closure. Wait for it or use `--force --reason '...'` only for intentional closure. In a group, members may reassign another member’s open item (unless assigned to the owner) to a current group member, and a tech lead may edit, comment on, close or reassign any item in that group.

## Recall

Check Items, `ORCA bot work list` and GitHub for current work. For past choices or preferences missing from MEMORY.md, search notes including memory/journal/ by distinctive topic words and read item comments, paging through closed items too. Use `memory` or a bounded search such as `find memory -maxdepth 2 -name '*.md' -exec grep -iHE 'word1|word2' {} +` (Windows, use `grep -riE --include='*.md' --exclude-dir=.git --exclude-dir=node_modules 'word1|word2' memory/`). Never crawl the whole home. If both searches fail, say you found no record.
