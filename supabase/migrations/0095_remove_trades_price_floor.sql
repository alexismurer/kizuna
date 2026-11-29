-- Private trades are gone: they mostly served alt accounts feeding a main one.
-- The market (listings, auctions, buy orders) stays, with a price floor so a card
-- can't be passed to another account for almost nothing.

-- 1. Close every open trade: escrowed cards unlock and escrowed coins go back
-- (same as _close_trade, but a lock never drops below zero).
with closed as (
  update trades set status = 'cancelled', closed_at = now()
  where status = 'open'
  returning id, from_id, give_currency
), unlock as (
  update inventory i set locked = greatest(i.locked - x.n, 0)
  from (select c.from_id, t.card_id, sum(t.count)::int as n
        from closed c join trade_items t on t.trade_id = c.id and t.side = 'give'
        group by 1, 2) x
  where i.player_id = x.from_id and i.card_id = x.card_id
), refund as (
  update players p set currency = p.currency + x.total
  from (select from_id, sum(give_currency)::int as total from closed where give_currency > 0 group by 1) x
  where p.id = x.from_id
)
insert into ledger (player_id, kind, currency_delta, card_id, card_delta, ref)
select from_id, 'trade_refund', give_currency, null, 0, id::text from closed where give_currency > 0;

-- 2. New offers and acceptances are refused (signatures kept for stale clients).
create or replace function propose_trade(p_to uuid, p_give jsonb, p_give_currency int, p_want jsonb, p_want_currency int)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  raise exception 'trades_disabled';
end $$;

create or replace function accept_trade(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'trades_disabled';
end $$;

-- 3. Trade achievements can no longer be earned.
delete from mission_claims where mission_key in (select key from missions where metric = 'trades_done');
delete from missions where metric = 'trades_done';

-- 4. Price floor: 10% of the card's value, rounded up. The value used is the higher of
-- the sales median and the catalogue default, so selling cheap repeatedly can't drag
-- the floor down below 10% of the default.
create function min_market_price(p_card_id int) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, ceil(greatest(
    coalesce(_sales_median(c.id), 0),
    default_value(c.rarity, c.favourites, _rarity_fav_median(c.rarity))
  ) * 0.10)::int)
  from cards c where c.id = p_card_id
$$;
revoke execute on function min_market_price(int) from public, anon;
grant execute on function min_market_price(int) to authenticated;

create or replace function create_listing(p_card_id int, p_price int) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_player players;
  v_id bigint;
begin
  v_player := require_player();
  if p_price is null or p_price < 1 or p_price > 1000000 then
    raise exception 'invalid_price';
  end if;
  if p_price < coalesce(min_market_price(p_card_id), 1) then
    raise exception 'price_too_low';
  end if;
  if exists (select 1 from inventory where player_id = v_player.id and card_id = p_card_id and protected) then
    raise exception 'card_protected';
  end if;
  update inventory set locked = locked + 1
  where player_id = v_player.id and card_id = p_card_id and count - locked >= 1;
  if not found then
    raise exception 'no_free_copy';
  end if;
  insert into listings (seller_id, card_id, price)
  values (v_player.id, p_card_id, p_price) returning id into v_id;
  return v_id;
end;
$$;

create or replace function create_auction(p_card_id int, p_start_price int, p_duration_h int) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_player players;
  v_id bigint;
begin
  v_player := require_player();
  if p_start_price is null or p_start_price < 1 or p_start_price > 1000000 then
    raise exception 'invalid_price';
  end if;
  if p_start_price < coalesce(min_market_price(p_card_id), 1) then
    raise exception 'price_too_low';
  end if;
  if p_duration_h is null or p_duration_h not in (1, 6, 24) then
    raise exception 'invalid_duration';
  end if;
  if exists (select 1 from inventory where player_id = v_player.id and card_id = p_card_id and protected) then
    raise exception 'card_protected';
  end if;
  update inventory set locked = locked + 1
  where player_id = v_player.id and card_id = p_card_id and count - locked >= 1;
  if not found then
    raise exception 'no_free_copy';
  end if;
  insert into auctions (seller_id, card_id, start_price, duration_h, ends_at)
  values (v_player.id, p_card_id, p_start_price, p_duration_h,
          date_trunc('second', now()) + make_interval(hours => p_duration_h))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function create_buy_order(p_card_id int, p_price int) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_player players;
  v_id bigint;
begin
  v_player := require_player();
  if p_price is null or p_price < 1 or p_price > 1000000 then
    raise exception 'invalid_price';
  end if;
  if not exists (select 1 from cards where id = p_card_id) then
    raise exception 'invalid_card';
  end if;
  if p_price < min_market_price(p_card_id) then
    raise exception 'price_too_low';
  end if;
  if v_player.currency < p_price then
    raise exception 'insufficient_currency';
  end if;
  insert into buy_orders (buyer_id, card_id, price)
  values (v_player.id, p_card_id, p_price) returning id into v_id;
  update players set currency = currency - p_price where id = v_player.id;
  insert into ledger (player_id, kind, currency_delta, card_id, card_delta, ref)
  values (v_player.id, 'buy_order', -p_price, p_card_id, 0, v_id::text);
  return v_id;
end;
$$;

-- 5. Open offers already under the floor are withdrawn: the card unlocks or the coins
-- come back. Auctions with bids stay (bids already sit at or above the start price).
with low as (
  update listings l set status = 'cancelled', closed_at = now()
  where l.status = 'open' and l.price < min_market_price(l.card_id)
  returning l.seller_id, l.card_id
)
update inventory i set locked = greatest(i.locked - x.n, 0)
from (select seller_id, card_id, count(*)::int as n from low group by 1, 2) x
where i.player_id = x.seller_id and i.card_id = x.card_id;

with low as (
  update auctions a set status = 'cancelled', closed_at = now()
  where a.status = 'open' and a.bid_count = 0 and a.start_price < min_market_price(a.card_id)
  returning a.seller_id, a.card_id
)
update inventory i set locked = greatest(i.locked - x.n, 0)
from (select seller_id, card_id, count(*)::int as n from low group by 1, 2) x
where i.player_id = x.seller_id and i.card_id = x.card_id;

with low as (
  update buy_orders o set status = 'cancelled', closed_at = now()
  where o.status = 'open' and o.price < min_market_price(o.card_id)
  returning o.id, o.buyer_id, o.card_id, o.price
), refund as (
  update players p set currency = p.currency + x.total
  from (select buyer_id, sum(price)::int as total from low group by 1) x
  where p.id = x.buyer_id
)
insert into ledger (player_id, kind, currency_delta, card_id, card_delta, ref)
select buyer_id, 'buy_order_refund', price, card_id, 0, id::text from low;
