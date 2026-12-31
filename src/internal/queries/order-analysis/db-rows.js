const normalizeRows = (result) => {
  if (Array.isArray(result)) {
    if (result.length > 0 && Array.isArray(result[0])) {
      return result[0];
    }
    return result;
  }
  if (result && typeof result === 'object') {
    const maybeRows = result.rows;
    if (Array.isArray(maybeRows)) {
      if (maybeRows.length > 0 && Array.isArray(maybeRows[0])) {
        return maybeRows[0];
      }
      return maybeRows;
    }
  }
  return [];
};

export { normalizeRows };
