# Hidden App

`pnpm app:hidden` runs the built app in a hidden window, on a profile and home of its own under `.cache/hidden-app/`. Use it to see a change in the real app: it never touches the owner's Squad, their accounts or the shared dev profile.

```bash
pnpm app:hidden start                 # builds first when src/ is newer than out/; about a minute then, else ten seconds
pnpm app:hidden shot sidebar          # .cache/hidden-app/shots/sidebar.png
pnpm app:hidden run check.js          # or `-` to read the script from stdin
pnpm app:hidden stop                  # it also stops after 30 idle minutes
```

It starts with a small git project, three bots (技术经理, 前端, 测试) and one group. A script is the body of an async function with:

- `page`: the Playwright page. `size(width, height)` sets the viewport, 1500×950 at first.
- `rpc(method, params)`: a host call that returns its result or throws, such as `rpc('bots.list', {})`.
- `shot(name)`: a screenshot; returns its path.
- `settings(name)`: opens Settings, at the page of its sidebar with that name when given, such as `settings('外观')`. Menu shortcuts such as Ctrl+, do nothing here: they belong to the system menu.
- Everything else opens as the owner opens it: `page.getByText('示例群').first().click()` for the group, `page.getByRole('button', { name: '管家' }).first().click()` for the manager. What you cannot reach by clicking, the owner cannot see either.
- `bots`, `group`, `repo`: what it started with.

Bots answer from the end-to-end tests' stand-in for Claude, so no quota is used. In a message to a bot:

- the word `slow` keeps it working for a minute;
- a line `run: <command>` runs in its shell, such as `run: orca bot item add --title "..."`;
- a line `say: <words>` is its reply.

`start --real-agents` uses the agents installed on this computer instead, signed out.
