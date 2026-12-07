-- El partido se guarda en "Partidos → Guardados" solo cuando el usuario lo
-- pide (al finalizar o antes de reiniciar). archivado_id apunta a esa foto
-- para volver a guardarla sin duplicar; reiniciar lo deja en NULL.
ALTER TABLE partidos ADD COLUMN IF NOT EXISTS archivado_id INTEGER REFERENCES partidos_archivados(id) ON DELETE SET NULL;
