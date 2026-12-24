import { refreshInstagramToken } from '../lib/instagram.mjs'

// Runs every Monday: Instagram tokens stop working after 60 days unless they are renewed.
export default async function handler() {
  try {
    console.log('Instagram token renewed:', await refreshInstagramToken())
  } catch (error) {
    console.error('Instagram token renewal failed.', error instanceof Error ? error.message : error)
  }
}

export const config = { schedule: '23 3 * * 1' }
