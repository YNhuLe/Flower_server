import initKnex from "knex";
import configuration from "../knexfile";
import type {Request, Response} from "express";
import { calculateGiftBoxPrice, normaliseItems } from "../services/giftBoxPricing";
import { GiftBoxError } from "../services/giftBoxPricing";
const knex = initKnex(configuration);

const getUserId = async (req:Request): Promise<number | null> =>{
    const auth0Id = (req as any).auth?.payload.sub;
    if(!auth0Id) return null;
    const user = await knex("users").where({auth0_id : auth0Id}).first("id");
    return user?.id ?? null;

}

const LOGIN_REQUIRED = {message: "PLease log in to save a gift box."}

/**
 * POST: /cart/gift-box
 * body: {items: [{gift_id, quantity}]}
 * Prices the box on the server and saves it as one cart entry
 */

const addGiftBoxToCart = async (req:Request, res: Response) : Promise<void> => {
    try{
        const userId = await getUserId(req);
        if(!userId){
            res.status(401).json(LOGIN_REQUIRED)
            return;
        }
        const items = normaliseItems(req.body?.items);
        const result = await knex.transaction(async (trx) =>{
            const price = await calculateGiftBoxPrice(trx, items);
            const [inserted] = await trx("custom_gift_boxes").insert({
                user_id : userId,
                status: "in_cart",
            packaging_fee_cents: price.packaging_cents
            }, ['id']);
            const giftBoxId = typeof inserted === "object" ? inserted.id : inserted;
            await trx("custom_gift_box_items").insert(
                price.lines.map((l) => (
                    {
                        custom_gift_box_id : giftBoxId,
                        gift_id: l.gift_id,
                        quantity: l.quantity
                    }
                ))

            );
            return { gift_box_id: giftBoxId, ...price};
            
        })

        res.status(200).json(result);



    }catch(error:any){
        if(error instanceof GiftBoxError){
            res.status(400).json({message: error.message});
            return

        }
        console.error(error)
        res.status(500).json({message: "Couldn't add your gift box to the cart."})
    }
}

/**
 * GET: /cart/gift-box/id
 * Return the gift box with its items at current price
 */

const getGiftBox = async (req:Request, res: Response): Promise<void> =>{
    try{
        const userId = await getUserId(req);
        if(!userId){
            res.status(401).json(LOGIN_REQUIRED)
        return;
    }
    const box = await knex("custom_gift_boxes")
    .where({id: req.params.id, user_id: userId})
    .first();

    if(!box){
        res.status(404).json({message:"Gift box not found."})
        return;
    }
    const items = await knex("custom_gift_box_Items")
    .where({custom_gift_box_id: box.id})
    .select("gift_id", "quantity");

    const price = await calculateGiftBoxPrice(knex, items);
    res.status(200).json({gift_box_id: box.id, status: box.status ,...price});

    }catch(error: any){
        if (error instanceof GiftBoxError){
            res.status(409).json({message: "Couldn't load the gift box"})
        }
    }
}

/**
 * DELETE /cart/gift-box/:id
 * 
 * Remove a box that is still in the cart (items cascade)
 */

const removeGiftBox = async ( req: Request, res:Response): Promise<void> => {


    try{
        const userId =await getUserId(req);
         if(!userId){
            res.status(401).json(LOGIN_REQUIRED);
            return;
         }
         const deleted = await knex("custom_gift_boxes")
         .where({id: req.params.id, user_id: userId, status: "in_cart"})
         .del();
         if(!deleted){
            res.status(404).json({message:"Gift box not found."});
            return;
         }
         res.sendStatus(204);
    }catch(error: any){
console.error(error);
res.status(500).json({message:"Couldn't remove the gift box."})
    }
}

export {addGiftBoxToCart, getGiftBox, removeGiftBox}