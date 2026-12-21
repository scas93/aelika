/** «Mariana López García» → «Mariana L.»: lo único que se enseña antes de que la persona confirme que es ella. */
export function nombreParaConfirmar(nombre: string): string {
  const [primero = '', segundo] = nombre.trim().split(/\s+/);
  return segundo ? `${primero} ${segundo.charAt(0).toUpperCase()}.` : primero;
}
