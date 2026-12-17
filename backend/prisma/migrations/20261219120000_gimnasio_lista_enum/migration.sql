-- Gimnasio, etapa 3b (parte 1). Un valor de enum nuevo va solo en su migración: no se puede usar en la misma transacción.
ALTER TYPE "ResultadoReservacion" ADD VALUE IF NOT EXISTS 'QUITADA_EN_LISTA';
