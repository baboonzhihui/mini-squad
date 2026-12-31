/** Commands of an ordinary chat that the manager has no use for: its engine and model are picked under
 *  its message box, and its session is renewed on its own. */
export const SQUAD_MANAGER_UNSUPPORTED_COMMANDS: ReadonlySet<string> = new Set([
  'clear',
  'new',
  'model',
  'effort',
  'resume'
])
