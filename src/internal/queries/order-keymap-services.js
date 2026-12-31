const visibleSlot = (seq) =>
  seq !== null && Number.isInteger(seq) && seq > 0 && seq <= 63 && (seq - 1) % 21 < 19;
function withPickupKeymapItem(items, pickup) {
  const existing = items.find((item) => item.itemId === 91);
  if (existing && visibleSlot(existing.seq)) return items;
  const occupied = new Set(items.filter((item) => item.itemId !== 91).map((item) => item.seq));
  const seq = Array.from({ length: 63 }, (_, index) => index + 1).find(
    (seq2) => visibleSlot(seq2) && !occupied.has(seq2)
  );
  if (seq === void 0) return items;
  return [...items.filter((item) => item.itemId !== 91), { ...pickup, seq }].sort(
    (a, b) => (a.seq ?? 64) - (b.seq ?? 64)
  );
}

export { withPickupKeymapItem };
