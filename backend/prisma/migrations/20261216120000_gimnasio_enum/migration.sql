-- IF NOT EXISTS: alguna base de desarrollo ya tenía el valor agregado a mano y la migración no debe tumbar el arranque.
ALTER TYPE "TipoStorefront" ADD VALUE IF NOT EXISTS 'GIMNASIO';
