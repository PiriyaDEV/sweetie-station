import { subscribeShippedParcels, trackShippedParcels } from '../lib/thailand-post.mjs'

// Runs every hour: refreshes Thailand Post status of shipped parcels and closes delivered, fully paid orders.
export default async function handler() {
  try {
    const result = await trackShippedParcels()
    console.log('Parcel tracking', JSON.stringify(result))
  } catch (error) {
    console.error('Parcel tracking run failed.', error instanceof Error ? error.message : error)
  }
  try {
    console.log('Parcel webhook', JSON.stringify(await subscribeShippedParcels()))
  } catch (error) {
    console.error('Parcel webhook subscription failed.', error instanceof Error ? error.message : error)
  }
}

export const config = { schedule: '17 * * * *' }
