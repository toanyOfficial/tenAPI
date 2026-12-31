// Adapted from dandorak_web e8514ac, lib/regular-order-remarks.ts
const HIDDEN_CHECKLIST_ID = '1';
const PICKUP_CHECKLIST_ID = '3';
const normalizeRemarksJson = (rawRemarks) => {
  const raw = String(rawRemarks ?? '').trim();
  if (!raw) return { remarks: '', checklist: [] };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const source = parsed;
      return {
        ...source,
        remarks: source.remarks ?? '',
        checklist: Array.isArray(source.checklist) ? source.checklist : []
      };
    }
  } catch {}
  return { remarks: raw, checklist: [] };
};
const buildRegularOrderHeaderRemarks = (enteredRemarks, clientRemarks, pickupRequested) => {
  const entered = normalizeRemarksJson(enteredRemarks);
  const client = normalizeRemarksJson(clientRemarks);
  const checklist = entered.checklist
    .map(String)
    .filter((id) => id !== HIDDEN_CHECKLIST_ID && id !== PICKUP_CHECKLIST_ID);
  if (client.checklist.some((item) => String(item) === HIDDEN_CHECKLIST_ID)) {
    checklist.push(HIDDEN_CHECKLIST_ID);
  }
  if (pickupRequested) checklist.push(PICKUP_CHECKLIST_ID);
  return JSON.stringify({ ...entered, checklist: [...new Set(checklist)] });
};
export { buildRegularOrderHeaderRemarks };
