/** Keep all fractional digits while returning browser-friendly ISO timestamps. */
export function postgresDateText(oid: number, value: string): string {
  if (oid === 1082) return value;
  return value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
}
