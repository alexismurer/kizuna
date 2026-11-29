-- A card's value is the median of its recent sales. Sales made under its old rarity
-- (e.g. a legendary sold for 10 before 0096 made it mythic) must not set its new value
-- or the 10% listing floor, so only sales since the last rarity change count.
alter table cards add column rarity_since timestamptz;

create function cards_rarity_since() returns trigger
language plpgsql as $$
begin
  new.rarity_since := now();
  return new;
end $$;

create trigger cards_rarity_since before update of rarity on cards
for each row when (old.rarity is distinct from new.rarity)
execute function cards_rarity_since();

-- the cards 0096 promoted (ranks 151-205 were legendary under the old top-3% cutoff)
update cards set rarity_since = now()
where rarity = 'mythic' and popularity_rank between 151 and 205;

create or replace function _sales_median(p_card_id int) returns int
language sql stable set search_path = public as $$
  select round((percentile_cont(0.5) within group (order by s.price))::numeric)::int
  from (
    select ms.price from market_sales ms
    join cards c on c.id = ms.card_id
    where ms.card_id = p_card_id
      and (c.rarity_since is null or ms.sold_at >= c.rarity_since)
    order by ms.sold_at desc, ms.id desc
    limit 10
  ) s
$$;
