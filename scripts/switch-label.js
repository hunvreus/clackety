export function label(id) {
  return id
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\b(Ibm|Skcm|Mx|Abs|Pbt)\b/g, (word) => word.toUpperCase())
    .replace('Novelkeys', 'NovelKeys')
    .replace('Nuphy', 'NuPhy')
    .replace('Leobog', 'LEOBOG')
    .replace('Type Joy', 'Type Joy · WebDevCody')
}
