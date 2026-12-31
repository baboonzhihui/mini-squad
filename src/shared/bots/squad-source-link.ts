// The GitHub issue or pull request a group works on. Only its link travels: its words are other people's.
import { buildGitHubRepoUrl, parseGitHubIssueOrPRLink } from '../github/repositories/links'

/** The link without credentials, a comment anchor or a query; null when it is no issue or pull request. */
export function squadSourceUrl(raw: string): string | null {
  const link = /^https:\/\//i.test(raw.trim()) ? parseGitHubIssueOrPRLink(raw) : null
  const repo = buildGitHubRepoUrl(link?.slug)
  return link && repo ? `${repo}/${link.type === 'pr' ? 'pull' : 'issues'}/${link.number}` : null
}

export function squadSourceLinks(text: string): string[] {
  const urls = text.match(/https:\/\/[^\s<>"'`()（）「」，。；、]+/giu) ?? []
  return [...new Set(urls.flatMap((url) => squadSourceUrl(url) ?? []))]
}

/** The link a proposed group keeps: the one the manager names if its owner gave it, so text it read
 *  can't put another there; else the only one in the owner's newest message. */
export function squadProposalSource(
  named: string | undefined,
  ownerMessages: readonly string[]
): string | undefined {
  const wanted = named ? squadSourceUrl(named) : null
  if (wanted && ownerMessages.some((text) => squadSourceLinks(text).includes(wanted))) {
    return wanted
  }
  const newest = squadSourceLinks(ownerMessages.at(-1) ?? '')
  return newest.length === 1 ? newest[0] : undefined
}
