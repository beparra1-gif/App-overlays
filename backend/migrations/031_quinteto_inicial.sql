-- Quinteto inicial guardado por equipo: al elegir la nómina en la Mesa, entra solo.
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS quinteto_inicial_ids INTEGER[] NOT NULL DEFAULT '{}';
