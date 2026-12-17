-- Opção de copão/combo que muda o preço: ex. "Red Bull à parte" (+R$ 8, já
-- descontando o Long One que não vai) ou "sem energético" (−R$ 4).
ALTER TABLE combo_choice_option ADD COLUMN IF NOT EXISTS price_delta numeric(14,2) NOT NULL DEFAULT 0;
