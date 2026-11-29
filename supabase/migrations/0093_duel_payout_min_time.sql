-- Duels pay from 10 seconds (was 60) and losses pay less: 1 vs AI (was 3), 3 vs friend (was 5).

create or replace function game_finish(p_match uuid, p_result text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_match game_matches;
  v_base int;
  v_amount int;
  v_tot record;
  v_hit bigint;
begin
  if p_result not in ('win', 'loss', 'draw') then raise exception 'invalid_result'; end if;
  select * into v_match from game_matches where id = p_match and player_id = v_uid for update;
  if not found then raise exception 'match_not_found'; end if;
  if v_match.finished_at is not null then raise exception 'already_finished'; end if;
  update game_matches set finished_at = now(), result = p_result where id = p_match;

  v_base := case
    when now() - v_match.started_at < interval '10 seconds' then 0
    when v_match.mode = 'friend' then case p_result when 'win' then 15 when 'draw' then 7 else 3 end
    else case p_result when 'win' then 10 when 'draw' then 5 else 1 end
  end;
  v_hit := _boss_hit_total(v_uid);
  v_amount := _pay_tickets(v_uid, v_base, v_match.game || '_' || p_result);
  select * into v_tot from _ticket_totals(v_uid);
  return jsonb_build_object('earned', v_amount, 'tickets', (select tickets from players where id = v_uid),
                            'today', v_tot.today, 'week', v_tot.week,
                            'bossDamage', _boss_hit_total(v_uid) - v_hit);
end $$;
