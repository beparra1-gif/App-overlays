-- Acta oficial del partido: cierre de planilla con firmas (árbitro, capitanes, planillero)
-- e informe arbitral. NULL = planilla abierta.
ALTER TABLE partidos ADD COLUMN IF NOT EXISTS acta JSONB;
