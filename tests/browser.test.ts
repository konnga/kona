import test from 'node:test'
import assert from 'node:assert/strict'
import { browserURL } from '../src/shared/browser.ts'

test('browser accepts explicit web URLs, domains, and loopback development addresses', () => {
  for (const [input, expected] of [
    [' https://example.com/path?q=one#two ', 'https://example.com/path?q=one#two'],
    ['example.com', 'https://example.com/'], ['example.com:8080/path', 'https://example.com:8080/path'],
    ['localhost:5173', 'http://localhost:5173/'], ['127.0.0.1:3000/a', 'http://127.0.0.1:3000/a'],
    ['[::1]:5173', 'http://[::1]:5173/'], ['http://localhost:1234', 'http://localhost:1234/'],
    ['https://例子.测试/页面', 'https://xn--fsqu00a.xn--0zwm56d/%E9%A1%B5%E9%9D%A2'],
  ]) assert.equal(browserURL(input!), expected)
})

test('browser rejects local files, executable protocols, embedded credentials, ambiguous paths and control characters', () => {
  for (const input of ['', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hello', 'about:blank', 'chrome://settings', 'mailto:a@example.com', 'https://user:secret@example.com', 'https://example.com\\@evil.test', 'https://example.com/\npath', 'https://exa mple.com', '/tmp/index.html', 'https://', 'x'.repeat(8193)]) {
    assert.throws(() => browserURL(input), undefined, input)
  }
})
