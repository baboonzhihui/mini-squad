import { describe, expect, it } from 'vitest'
import { publicSquadErrorText } from './squad-public-error'

describe('publicSquadErrorText', () => {
  it('redacts Windows, UNC and POSIX paths before errors reach clients', () => {
    const windows = publicSquadErrorText(new Error('failed C:\\Users\\me\\secret\\file.md'))
    expect(windows).not.toContain('Users')
    expect(windows).not.toContain('secret')
    expect(windows).toContain('<本地路径>')

    const forward = publicSquadErrorText('failed C:/Users/me/secret/file.md')
    expect(forward).not.toContain('Users')
    expect(forward).toContain('<本地路径>')

    const unc = publicSquadErrorText('failed \\\\fileserver\\share\\secret.md')
    expect(unc).not.toContain('fileserver')
    expect(unc).toContain('<本地路径>')

    const posix = publicSquadErrorText('failed /opt/service/secret/file.txt')
    expect(posix).not.toContain('/opt/service')
    expect(posix).toContain('<本地路径>')
  })

  it('strips control characters, bounds the message and falls back when empty', () => {
    expect(publicSquadErrorText('line1\nline2\t\u0007end')).toBe('line1 line2 end')
    expect(publicSquadErrorText('', '默认错误')).toBe('默认错误')
    expect(publicSquadErrorText(new Error('x'.repeat(500)))).toHaveLength(240)
    expect(publicSquadErrorText(new Error('x'.repeat(500))).endsWith('…')).toBe(true)
    expect(publicSquadErrorText({ secret: true }, '默认错误')).toBe('默认错误')
  })
})
