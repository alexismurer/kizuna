-- Moderation insights: hashed login fingerprints, a full staff overview of one player,
-- and the most lopsided trading pairs (to spot players feeding a main account).

-- One row per player x fingerprint. Hashes are HMACs made by the app server: raw IPs
-- and device ids never reach the database.
create table login_fingerprints (
  player_id uuid not null references players on delete cascade,
  kind text not null check (kind in ('ip', 'device')),
  hash text not null check (length(hash) between 16 and 128),
  label text,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  hits int not null default 1,
  primary key (player_id, kind, hash)
);
create index login_fingerprints_hash on login_fingerprints (kind, hash);
alter table login_fingerprints enable row level security;

-- Called by the request proxy at most every 12 hours per browser and account.
create function record_fingerprint(p_ip text, p_device text, p_label text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := auth.uid();
begin
  if v_id is null or not exists (select 1 from players where id = v_id) then return; end if;
  insert into login_fingerprints as f (player_id, kind, hash, label)
  select v_id, k, h, case when k = 'device' then left(p_label, 120) end
  from (values ('ip', p_ip), ('device', p_device)) v(k, h)
  where h is not null and length(h) between 16 and 128
  on conflict (player_id, kind, hash) do update
    set last_at = now(), hits = f.hits + 1, label = coalesce(excluded.label, f.label);
end $$;
revoke execute on function record_fingerprint(text, text, text) from public, anon;
grant execute on function record_fingerprint(text, text, text) to authenticated;

-- Everything staff can know about one player, in one call (loaded when the drawer opens).
create function admin_player_overview(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not is_staff() then raise exception 'not_admin'; end if;
  with mine as (
    select t.*, case when t.from_id = p_id then t.to_id else t.from_id end as partner
    from trades t where p_id in (t.from_id, t.to_id)
  ), moves as (
    -- every card that moved in an accepted trade, signed from this player's side
    select m.id, m.partner, ti.card_id,
           case when (ti.side = 'give') = (m.to_id = p_id) then ti.count else -ti.count end as delta
    from mine m join trade_items ti on ti.trade_id = m.id
    where m.status = 'accepted'
  ), vals as (
    select * from card_values(array(select distinct card_id from moves))
  ), cash as (
    select m.id, m.partner,
           case when m.to_id = p_id then m.give_currency - m.want_currency
                else m.want_currency - m.give_currency end as delta
    from mine m where m.status = 'accepted'
  ), partners as (
    select x.partner, count(distinct x.id) as trades,
           sum(x.cards_in) as cards_in, sum(x.cards_out) as cards_out,
           sum(x.value_in) as value_in, sum(x.value_out) as value_out,
           sum(x.cur) as currency_net
    from (
      select mv.id, mv.partner,
             greatest(mv.delta, 0) as cards_in, greatest(-mv.delta, 0) as cards_out,
             greatest(mv.delta, 0) * coalesce(v.value, 0) as value_in,
             greatest(-mv.delta, 0) * coalesce(v.value, 0) as value_out, 0 as cur
      from moves mv left join vals v on v.card_id = mv.card_id
      union all
      select c.id, c.partner, 0, 0, 0, 0, c.delta from cash c
    ) x group by x.partner
  ), fp as (
    select * from login_fingerprints where player_id = p_id
  ), linked as (
    select o.player_id, array_agg(distinct o.kind order by o.kind) as kinds, max(o.last_at) as last_at
    from fp join login_fingerprints o on o.kind = fp.kind and o.hash = fp.hash and o.player_id <> p_id
    group by o.player_id
  ), hits as (
    select h.*, b.card_id, b.hp, b.defeated_at,
           (select count(*) + 1 from boss_hits r where r.week_start = h.week_start and r.damage > h.damage) as rank
    from boss_hits h join bosses b on b.week_start = h.week_start
    where h.player_id = p_id
  )
  select jsonb_build_object(
    'trades', jsonb_build_object(
      'proposed', (select count(*) from mine where from_id = p_id),
      'received', (select count(*) from mine where to_id = p_id),
      'accepted', (select count(*) from mine where status = 'accepted'),
      'declined', (select count(*) from mine where status = 'declined'),
      'open', (select count(*) from mine where status = 'open'),
      'partners', (select count(*) from partners),
      'cardsIn', (select coalesce(sum(cards_in), 0) from partners),
      'cardsOut', (select coalesce(sum(cards_out), 0) from partners),
      'valueIn', (select coalesce(sum(value_in), 0) from partners),
      'valueOut', (select coalesce(sum(value_out), 0) from partners),
      'currencyNet', (select coalesce(sum(currency_net), 0) from partners),
      'lastAt', (select max(closed_at) from mine where status = 'accepted')),
    'topPartners', coalesce((select jsonb_agg(jsonb_build_object(
        'id', pa.partner, 'username', pl.username, 'bannedAt', pl.banned_at,
        'trades', pa.trades, 'cardsIn', pa.cards_in, 'cardsOut', pa.cards_out,
        'valueIn', pa.value_in, 'valueOut', pa.value_out, 'currencyNet', pa.currency_net,
        'linked', exists (select 1 from linked l where l.player_id = pa.partner))
        order by pa.trades desc, pa.value_in + pa.value_out desc)
      from (select * from partners order by trades desc, value_in + value_out desc limit 3) pa
      join players pl on pl.id = pa.partner), '[]'),
    'market', jsonb_build_object(
      'listingsSold', (select count(*) from listings where seller_id = p_id and status = 'sold'),
      'listingsRevenue', (select coalesce(sum(price), 0) from listings where seller_id = p_id and status = 'sold'),
      'listingsBought', (select count(*) from listings where buyer_id = p_id and status = 'sold'),
      'listingsSpent', (select coalesce(sum(price), 0) from listings where buyer_id = p_id and status = 'sold'),
      'listingsOpen', (select count(*) from listings where seller_id = p_id and status = 'open'),
      'auctionsSold', (select count(*) from auctions where seller_id = p_id and status = 'sold'),
      'auctionsRevenue', (select coalesce(sum(top_bid), 0) from auctions where seller_id = p_id and status = 'sold'),
      'auctionsWon', (select count(*) from auctions where top_bidder = p_id and status = 'sold'),
      'auctionsSpent', (select coalesce(sum(top_bid), 0) from auctions where top_bidder = p_id and status = 'sold'),
      'bids', (select count(*) from bids where bidder_id = p_id),
      'ordersFilled', (select count(*) from buy_orders where buyer_id = p_id and status = 'filled'),
      'ordersSoldInto', (select count(*) from buy_orders where seller_id = p_id and status = 'filled'),
      -- buying another player's listing over and over is the other way to move value
      'topSeller', (select jsonb_build_object('username', s.username, 'count', x.n, 'spent', x.spent)
        from (select seller_id, count(*) as n, sum(price) as spent from listings
              where buyer_id = p_id and status = 'sold' group by seller_id order by count(*) desc limit 1) x
        join players s on s.id = x.seller_id)),
    'boss', jsonb_build_object(
      'damage', (select coalesce(sum(damage), 0) from hits),
      'secretDamage', (select coalesce(sum(secret_damage), 0) from hits),
      'weeks', (select count(*) from hits where damage > 0),
      'best', (select coalesce(max(damage), 0) from hits),
      'bestRank', (select min(rank) from hits where damage > 0),
      'claims', (select count(*) from boss_claims where player_id = p_id),
      'recent', coalesce((select jsonb_agg(jsonb_build_object(
          'week', h.week_start, 'card', c.name, 'damage', h.damage, 'secretDamage', h.secret_damage,
          'rank', h.rank, 'defeated', h.defeated_at is not null) order by h.week_start desc)
        from (select * from hits order by week_start desc limit 5) h join cards c on c.id = h.card_id), '[]')),
    'games', coalesce((select jsonb_agg(jsonb_build_object(
        'game', g.game, 'mode', g.mode, 'played', g.n, 'wins', g.w, 'losses', g.l, 'draws', g.d, 'lastAt', g.last_at)
        order by g.n desc)
      from (select game, mode, count(*) filter (where finished_at is not null) as n,
                   count(*) filter (where result = 'win') as w, count(*) filter (where result = 'loss') as l,
                   count(*) filter (where result = 'draw') as d, max(started_at) as last_at
            from game_matches where player_id = p_id group by game, mode) g), '[]'),
    'arcade', coalesce((select jsonb_agg(jsonb_build_object(
        'game', a.game, 'runs', a.n, 'best', a.best, 'tickets', a.tickets) order by a.n desc)
      from (select game, count(*) as n, max(score) as best, coalesce(sum(tickets), 0) as tickets
            from arcade_runs where player_id = p_id and finished_at is not null group by game) a), '[]'),
    'social', jsonb_build_object(
      'friends', (select count(*) from friendships where p_id in (a, b) and status = 'accepted'),
      'pendingFriends', (select count(*) from friendships where p_id in (a, b) and status = 'pending'),
      'chatMessages', (select count(*) from chat_messages where author_id = p_id and deleted_at is null),
      'dmsSent', (select count(*) from direct_messages where from_id = p_id),
      'dmsReceived', (select count(*) from direct_messages where to_id = p_id),
      'missionsClaimed', (select count(*) from mission_claims where player_id = p_id),
      'wishlist', (select count(*) from wishlist where player_id = p_id)),
    'ledger', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', l.kind, 'count', l.n, 'currency', l.cur, 'cards', l.cards) order by l.n desc)
      from (select kind, count(*) as n, coalesce(sum(currency_delta), 0) as cur, coalesce(sum(card_delta), 0) as cards
            from ledger where player_id = p_id group by kind) l), '[]'),
    'recentLedger', coalesce((select jsonb_agg(jsonb_build_object(
        'at', l.created_at, 'kind', l.kind, 'currency', l.currency_delta, 'card', c.name, 'cards', l.card_delta)
        order by l.created_at desc, l.id desc)
      from (select * from ledger where player_id = p_id order by created_at desc, id desc limit 30) l
      left join cards c on c.id = l.card_id), '[]'),
    'fingerprints', jsonb_build_object(
      'ips', (select count(*) from fp where kind = 'ip'),
      'devices', coalesce((select jsonb_agg(jsonb_build_object(
          'label', label, 'short', left(hash, 8), 'firstAt', first_at, 'lastAt', last_at, 'hits', hits)
          order by last_at desc) from fp where kind = 'device'), '[]'),
      'firstAt', (select min(first_at) from fp)),
    'linked', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.player_id, 'username', pl.username, 'bannedAt', pl.banned_at, 'kinds', l.kinds, 'lastAt', l.last_at,
        'trades', coalesce((select pa.trades from partners pa where pa.partner = l.player_id), 0))
        order by array_length(l.kinds, 1) desc, l.last_at desc)
      from linked l join players pl on pl.id = l.player_id), '[]')
  ) into v;
  return v;
end $$;
revoke execute on function admin_player_overview(uuid) from public, anon;
grant execute on function admin_player_overview(uuid) to authenticated;

-- Pairs of players ranked by how one-sided their accepted trades are. Card value uses
-- card_values (sales median, else the popularity default); currency counts at face value.
create function admin_trade_pairs() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not is_staff() then raise exception 'not_admin'; end if;
  with acc as (
    select * from trades where status = 'accepted'
  ), vals as (
    select * from card_values(array(select distinct ti.card_id from trade_items ti join acc on acc.id = ti.trade_id))
  ), flows as (
    -- value received by each side of every accepted trade
    select t.id, t.from_id, t.to_id, t.closed_at,
           t.want_currency + coalesce(sum(ti.count * coalesce(v.value, 0)) filter (where ti.side = 'want'), 0) as to_from,
           t.give_currency + coalesce(sum(ti.count * coalesce(v.value, 0)) filter (where ti.side = 'give'), 0) as to_to,
           coalesce(sum(ti.count) filter (where ti.side = 'want'), 0) as cards_to_from,
           coalesce(sum(ti.count) filter (where ti.side = 'give'), 0) as cards_to_to
    from acc t left join trade_items ti on ti.trade_id = t.id left join vals v on v.card_id = ti.card_id
    group by t.id, t.from_id, t.to_id, t.closed_at, t.want_currency, t.give_currency
  ), pairs as (
    select least(from_id, to_id) as a, greatest(from_id, to_id) as b,
           count(*) as trades, max(closed_at) as last_at,
           sum(case when from_id < to_id then to_from else to_to end) as a_got,
           sum(case when from_id < to_id then to_to else to_from end) as b_got,
           sum(case when from_id < to_id then cards_to_from else cards_to_to end) as a_cards,
           sum(case when from_id < to_id then cards_to_to else cards_to_from end) as b_cards
    from flows group by 1, 2
  ), scored as (
    select p.*, abs(a_got - b_got) as gap,
           abs(a_got - b_got)::numeric / greatest(a_got + b_got, 1) as skew,
           exists (select 1 from login_fingerprints x join login_fingerprints y
                   on y.kind = x.kind and y.hash = x.hash and y.player_id = p.b
                   where x.player_id = p.a) as linked,
           (select array_agg(distinct x.kind order by x.kind) from login_fingerprints x join login_fingerprints y
                   on y.kind = x.kind and y.hash = x.hash and y.player_id = p.b
                   where x.player_id = p.a) as linked_kinds
    from pairs p
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'receiver', jsonb_build_object('id', r.id, 'username', r.username, 'bannedAt', r.banned_at),
      'giver', jsonb_build_object('id', g.id, 'username', g.username, 'bannedAt', g.banned_at),
      'trades', s.trades, 'lastAt', s.last_at,
      'received', greatest(s.a_got, s.b_got), 'returned', least(s.a_got, s.b_got),
      'cardsReceived', case when s.a_got >= s.b_got then s.a_cards else s.b_cards end,
      'cardsReturned', case when s.a_got >= s.b_got then s.b_cards else s.a_cards end,
      'gap', s.gap, 'skew', round(s.skew, 3), 'linked', coalesce(s.linked_kinds, '{}'))
      order by s.linked desc, s.skew * s.gap desc), '[]')
  into v
  from (select * from scored where gap > 0 order by linked desc, skew * gap desc limit 100) s
  join players r on r.id = case when s.a_got >= s.b_got then s.a else s.b end
  join players g on g.id = case when s.a_got >= s.b_got then s.b else s.a end;
  return v;
end $$;
revoke execute on function admin_trade_pairs() from public, anon;
grant execute on function admin_trade_pairs() to authenticated;
