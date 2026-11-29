import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveOrderLineImages } from '../netlify/lib/database.mjs'

test('master item photos fall back to their source row when stored line photos are empty', () => {
  const sourcePhotos = ['data:image/webp;base64,source-photo']
  assert.deepEqual(resolveOrderLineImages({ sourceType: 'master', lineImages: [], sourceImages: sourcePhotos }), sourcePhotos)
})

test('explicitly empty override photos remain empty and do not restore the source photo', () => {
  const sourcePhotos = ['data:image/webp;base64,source-photo']
  assert.deepEqual(resolveOrderLineImages({ sourceType: 'override', lineImages: [], sourceImages: sourcePhotos }), [])
})

test('stored photos take precedence over source-row photos', () => {
  const storedPhotos = ['data:image/webp;base64,override-photo']
  const sourcePhotos = ['data:image/webp;base64,source-photo']
  assert.deepEqual(resolveOrderLineImages({ sourceType: 'override', lineImages: storedPhotos, sourceImages: sourcePhotos }), storedPhotos)
})
