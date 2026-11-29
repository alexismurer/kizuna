-- Mythic is now the 205 most popular characters (was the top 3%, about 150).
-- Rarity is stored per card, so promote the ranks 151-205 that the old cutoff left legendary.
update cards set rarity = 'mythic'
where popularity_rank <= 205 and rarity <> 'mythic';

-- pending MAL candidates carry their own rarity, picked up when staff add them
update mal_candidates set rarity = 'mythic'
where popularity_rank <= 205 and rarity <> 'mythic';
