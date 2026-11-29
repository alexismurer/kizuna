import { describe, it, expect } from 'vitest'
import { admin, newPlayer, giveCards } from './helpers'

async function cardOf(rarity: string): Promise<number> {
  const { data, error } = await admin.from('cards').select('id').eq('rarity', rarity).order('id').limit(1)
  if (error) throw error
  return data![0].id as number
}

describe('market price floor', () => {
  for (const rarity of ['legendary', 'mythic']) {
    it(`${rarity}: create_listing, create_auction and create_buy_order refuse one below min_market_price and accept the floor`, async () => {
      const { userId, client } = await newPlayer({ currency: 10000 })
      const card = await cardOf(rarity)
      await giveCards(userId, card, 2)
      const floor = (await client.rpc('min_market_price', { p_card_id: card })).data as number
      expect(floor).toBeGreaterThan(1)

      const lowListing = await client.rpc('create_listing', { p_card_id: card, p_price: floor - 1 })
      expect(lowListing.error?.message).toContain('price_too_low')
      expect((await client.rpc('create_listing', { p_card_id: card, p_price: floor })).error).toBeNull()

      const lowAuction = await client.rpc('create_auction', { p_card_id: card, p_start_price: floor - 1, p_duration_h: 1 })
      expect(lowAuction.error?.message).toContain('price_too_low')
      expect((await client.rpc('create_auction', { p_card_id: card, p_start_price: floor, p_duration_h: 1 })).error).toBeNull()

      const lowOrder = await client.rpc('create_buy_order', { p_card_id: card, p_price: floor - 1 })
      expect(lowOrder.error?.message).toContain('price_too_low')
      expect((await client.rpc('create_buy_order', { p_card_id: card, p_price: floor })).error).toBeNull()
    })
  }
})
