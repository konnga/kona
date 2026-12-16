import test from 'node:test'
import assert from 'node:assert/strict'
import { browserURL, browserURLTitle, isFileBrowserURL } from '../src/shared/browser.ts'

test('browser accepts explicit web URLs, domains, loopback development addresses, and local file URLs', () => {
  for (const [input, expected] of [
    [' https://example.com/path?q=one#two ', 'https://example.com/path?q=one#two'],
    ['example.com', 'https://example.com/'], ['example.com:8080/path', 'https://example.com:8080/path'],
    ['localhost:5173', 'http://localhost:5173/'], ['127.0.0.1:3000/a', 'http://127.0.0.1:3000/a'],
    ['[::1]:5173', 'http://[::1]:5173/'], ['http://localhost:1234', 'http://localhost:1234/'],
    ['https://例子.测试/页面', 'https://xn--fsqu00a.xn--0zwm56d/%E9%A1%B5%E9%9D%A2'],
    ['file:///Users/demo/output/CF30.html', 'file:///Users/demo/output/CF30.html'],
    ['file://localhost/Users/demo/my docs/index.html', 'file:///Users/demo/my%20docs/index.html'],
  ]) assert.equal(browserURL(input!), expected)
  assert.equal(isFileBrowserURL('file:///Users/demo/output/CF30.html'), true)
  assert.equal(isFileBrowserURL('https://example.com/'), false)
  assert.equal(browserURLTitle('file:///Users/demo/output/CF30.html'), 'CF30.html')
  assert.equal(browserURLTitle('https://example.com:8080/path'), 'example.com:8080')
})

test('browser rejects remote file hosts, executable protocols, embedded credentials, ambiguous paths and control characters', () => {
  for (const input of ['', 'file:///', 'file://evil.test/share/a.html', 'file://user:pass@localhost/tmp/a.html', 'file:///tmp\\a.html', 'javascript:alert(1)', 'data:text/html,hello', 'about:blank', 'chrome://settings', 'mailto:a@example.com', 'https://user:secret@example.com', 'https://example.com\\@evil.test', 'https://example.com/\npath', 'https://exa mple.com', '/tmp/index.html', 'https://', 'x'.repeat(8193)]) {
    assert.throws(() => browserURL(input), undefined, input)
  }
})
