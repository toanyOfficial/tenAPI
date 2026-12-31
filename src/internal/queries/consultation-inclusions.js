import { parseIncludedItemIds } from './included-item-set.js';

function consultationIncludedItemIds(value) {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some(
      (id) =>
        !(typeof id === 'number' || (typeof id === 'string' && /^\d+$/.test(id))) ||
        !Number.isSafeInteger(Number(id)) ||
        Number(id) <= 0
    )
  )
    return null;
  return parseIncludedItemIds(parsed);
}

export { consultationIncludedItemIds };
