const parseIncludedItemIds = (value) => {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return [...new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
};

export { parseIncludedItemIds };
