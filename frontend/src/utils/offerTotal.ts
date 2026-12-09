/** Whether an offer shows its total: chosen by hand, or automatically only when some line has a quantity. */
export function offerShowsTotal(o: { show_total?: boolean | null; items?: { quantita?: any }[] }): boolean {
  if (o.show_total === true || o.show_total === false) return o.show_total;
  return (o.items || []).some(i => Number(i.quantita) > 0);
}
