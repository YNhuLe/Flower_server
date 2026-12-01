
import type { Knex } from "knex";
 
export const PACKAGING_FEE_CENTS = 499;
export const MAX_ITEMS_PER_BOX = 10;
 
export interface GiftBoxItemInput {
  gift_id: number;
  quantity: number;
}
 
export interface PricedLine {
  gift_id: number;
  name: string;
  quantity: number;
  unit_price_cents: number;
  line_total_cents: number;
}
 
export interface GiftBoxPrice {
  lines: PricedLine[];
  total_items: number;
  subtotal_cents: number;
  packaging_cents: number;
  discount_cents: number; 
  total_cents: number;
}

export class GiftBoxError extends Error {}

const toCents = (price: number | string) => Math.round(Number(price) * 100);

/**
 *check the requests body shape and merge duplicates gift_ids
 */

export function normaliseItems(raw: unknown): GiftBoxItemInput[] {
    if (!Array.isArray(raw) || raw.length === 0){
        throw new GiftBoxError("Add at least one item to your giftbox.")
    }

    const merged = new Map<number, number>();
    for( const entry of raw){
        const giftId = Number(entry?.gift_id);
        const quantity = Number(entry?.quantity);

          if (!Number.isInteger(giftId) || giftId <= 0) {
      throw new GiftBoxError("Invalid gift item.");
    }
        if( !Number.isInteger(quantity) || quantity < 1){
           throw new GiftBoxError("Each item needs a quantity of at least 1.");
        }

        merged.set(giftId, (merged.get(giftId) ?? 0) + quantity);
    }

    return [...merged].map(([gift_id, quantity]) => ({gift_id, quantity}))
}

/**
 * Looks up current prices and stock by gift_id and prices the box.
 * Never uses prices sent by the client.
 * Pass a transaction (trx) when calling inside one.
 */

export async function calculateGiftBoxPrice(
db:Knex | Knex.Transaction,
items: GiftBoxItemInput[],

): Promise<GiftBoxPrice> {
    const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
    if( totalItems > MAX_ITEMS_PER_BOX){
throw new GiftBoxError ( `A gift box can hold at most ${MAX_ITEMS_PER_BOX} items.`);
    }

    const ids = items.map((i) => i.gift_id);
    const rows: {gift_id: number; name : string; price: number | string; stock : number | null;
        is_active: boolean
    }[] = await db('gift_items').whereIn('id', ids).select('id as gift_id', "name", "price", "stock", "is_active");

    const byId = new Map(rows.map((r)=> [Number(r.gift_id), r]));

    const lines: PricedLine[] = items.map(({gift_id, quantity}) =>{
        const row = byId.get(gift_id);
        if(!row || !row.is_active){
            throw new GiftBoxError("One of the item in your box is no longer available.");
        }

        if(row.stock !== null && quantity > row.stock){
            throw new GiftBoxError(
                row.stock === 0
                ? `${row.name} is out of stock.` : `Only ${row.stock} of ${row.name} left in stock.`
            )
        }

        const unit = toCents(row.price);
        return{
            gift_id,
            name: row.name,
            quantity,
            unit_price_cents: unit,
            line_total_cents: unit * quantity,
        }

    });

    const subtotal = lines.reduce((sum, l) => sum + l.line_total_cents, 0);
    const packaging = PACKAGING_FEE_CENTS;
    const discount = 0;
  return {
    lines,
    total_items: totalItems,
    subtotal_cents: subtotal,
    packaging_cents: packaging,
    discount_cents: discount,
    total_cents: subtotal + packaging - discount,
  };

     
}