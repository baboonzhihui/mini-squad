/** A model's name where the agent's icon stands beside it, so the agent isn't named again:
 *  "OpenCode Go / DeepSeek V4.1" reads "DeepSeek V4.1". */
export function modelNameBesideIcon(modelLabel: string, agentLabel: string): string {
  const [, provider, name] = /^([^/]+)\/\s*(.+)$/.exec(modelLabel) ?? []
  const agent = agentLabel.split(' ')[0]?.toLowerCase()
  return name && agent && provider?.trim().toLowerCase().startsWith(agent) ? name : modelLabel
}
