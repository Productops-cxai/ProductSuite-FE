/** Ids of the sub-clients chosen by name in a FilterMultiSelect. Empty = all. */
export function portfolioIdsByName(portfolios: { id: number; name: string }[], names: string[]) {
  return portfolios.filter((p) => names.includes(p.name)).map((p) => p.id);
}

export function subClientNames(portfolios: { name: string }[]) {
  return [...new Set(portfolios.map((p) => p.name))];
}
