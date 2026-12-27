import test from 'node:test'
import assert from 'node:assert/strict'
import { imagePaths } from '@kona/web/image-viewer'

test('imagePaths resolves workspace-relative, outside-workspace, Windows, and missing inputs', () => {
  assert.equal(imagePaths('/repo/kona', undefined), null)
  assert.equal(imagePaths('/repo/kona', '   '), null)

  assert.deepEqual(imagePaths('/repo/kona', 'images/01-hero.png'), {
    absolute: '/repo/kona/images/01-hero.png',
    relative: 'images/01-hero.png',
  })

  assert.deepEqual(imagePaths('/repo/kona', '/repo/kona/docs/../images/01-hero.png'), {
    absolute: '/repo/kona/images/01-hero.png',
    relative: 'images/01-hero.png',
  })

  assert.deepEqual(imagePaths('/repo/kona', '/repo/kona-promo/x/01-hero.png'), {
    absolute: '/repo/kona-promo/x/01-hero.png',
    relative: '../kona-promo/x/01-hero.png',
  })

  assert.deepEqual(imagePaths('/repo/kona', '../kona-promo/x/01-hero.png'), {
    absolute: '/repo/kona-promo/x/01-hero.png',
    relative: '../kona-promo/x/01-hero.png',
  })

  assert.deepEqual(imagePaths('C:\\work\\kona', 'C:\\work\\kona\\docs\\shot.png'), {
    absolute: 'C:\\work\\kona\\docs\\shot.png',
    relative: 'docs/shot.png',
  })

  assert.deepEqual(imagePaths('C:\\work\\kona', 'D:\\assets\\shot.png'), {
    absolute: 'D:\\assets\\shot.png',
    relative: 'D:\\assets\\shot.png',
  })

  assert.deepEqual(imagePaths(undefined, 'images/shot.png'), {
    absolute: 'images/shot.png',
    relative: 'images/shot.png',
  })
})
