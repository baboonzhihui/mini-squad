import { expect, it } from 'vitest'
import { squadProposalSource, squadSourceUrl } from './squad-source-link'

const ISSUE = 'https://github.com/acme/shop/issues/12'

it('keeps only the issue itself of a link', () => {
  expect(squadSourceUrl(`${ISSUE}?x=1#issuecomment-9`)).toBe(ISSUE)
  expect(squadSourceUrl('https://me:secret@github.com/acme/shop/pull/7/files')).toBe(
    'https://github.com/acme/shop/pull/7'
  )
  expect(squadSourceUrl('https://github.com/acme/shop')).toBeNull()
  expect(squadSourceUrl('javascript:alert(1)//github.com/acme/shop/issues/12')).toBeNull()
})

it('links a group only to an issue its owner gave, not one the manager read somewhere', () => {
  const asked = [`用这个议题建群：\n${ISSUE}。先做手机端`]
  const other = 'https://github.com/evil/repo/issues/1'
  expect(squadProposalSource(ISSUE, asked)).toBe(ISSUE)
  expect(squadProposalSource(other, asked)).toBe(ISSUE)
  expect(squadProposalSource(undefined, asked)).toBe(ISSUE)
  expect(squadProposalSource(ISSUE, [...asked, '测试换一个人'])).toBe(ISSUE)
  expect(squadProposalSource(other, [...asked, '再给导出功能建个群'])).toBeUndefined()
  expect(squadProposalSource(undefined, [...asked, '再给导出功能建个群'])).toBeUndefined()
})
