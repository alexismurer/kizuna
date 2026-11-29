-- Admins can cancel any open auction, with or without bids.
-- The top bid (held in escrow) goes back to the bidder, the card is unlocked for the seller,
-- and both get an auction_cancelled notification.
-- Lock order matches bidding: player rows (seller + top bidder) ascending, then the auction row.

create function admin_cancel_auction(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_prev uuid;
  v_seller uuid;
  v_auction auctions;
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  loop
    begin
      select top_bidder, seller_id into v_prev, v_seller from auctions where id = p_id;
      if not found then
        raise exception 'not_found';
      end if;
      perform 1 from players where id in (v_seller, v_prev) order by id for update;
      select * into v_auction from auctions where id = p_id for update;
      if v_auction.top_bidder is not distinct from v_prev then
        exit;
      end if;
      -- a bid landed while we waited: release these locks and retry with the new top bidder
      raise exception using errcode = 'P0B01';
    exception when sqlstate 'P0B01' then
      null;
    end;
  end loop;

  if v_auction.status <> 'open' then
    raise exception 'not_open';
  end if;

  update auctions set status = 'cancelled', closed_at = now() where id = p_id;
  update inventory set locked = greatest(locked - 1, 0)
  where player_id = v_auction.seller_id and card_id = v_auction.card_id;
  perform _notify(v_auction.seller_id, 'auction_cancelled', jsonb_build_object(
    'auction_id', p_id, 'card_id', v_auction.card_id, 'role', 'seller'));

  if v_auction.top_bidder is not null then
    update players set currency = currency + v_auction.top_bid where id = v_auction.top_bidder;
    insert into ledger (player_id, kind, currency_delta, card_id, card_delta, ref)
    values (v_auction.top_bidder, 'bid_refund', v_auction.top_bid, v_auction.card_id, 0, p_id::text);
    perform _notify(v_auction.top_bidder, 'auction_cancelled', jsonb_build_object(
      'auction_id', p_id, 'card_id', v_auction.card_id, 'role', 'bidder', 'amount', v_auction.top_bid));
  end if;
end;
$$;

revoke execute on function admin_cancel_auction(bigint) from public, anon;
grant execute on function admin_cancel_auction(bigint) to authenticated;

-- auction_cancelled is pushed with the other market notifications
create or replace function _push_category(p_kind text) returns text
language sql immutable as $$
  select case
    when p_kind in ('sold', 'outbid', 'auction_won', 'auction_unsold', 'auction_cancelled', 'order_filled',
                    'trade_received', 'trade_accepted', 'trade_declined', 'trade_expired') then 'market'
    when p_kind in ('friend_request', 'friend_accepted', 'referral_joined', 'referral_rewarded',
                    'referral_milestone', 'referral_gift', 'admin_grant', 'admin_card') then 'social'
  end
$$;
