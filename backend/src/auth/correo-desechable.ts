import { DOMINIOS_DESECHABLES } from './dominios-desechables';

const DOMINIOS = new Set(DOMINIOS_DESECHABLES);

export function esCorreoDesechable(email: string): boolean {
  const partes = (email.split('@').pop() ?? '').toLowerCase().split('.');
  return partes.some(
    (_, i) => i < partes.length - 1 && DOMINIOS.has(partes.slice(i).join('.')),
  );
}
