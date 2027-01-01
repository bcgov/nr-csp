/** Who last saved the record and when, from the backend's refusal of a save made from an out-of-date copy. */
export interface StaleRecord {
  /** BC time without an offset, e.g. "2026-12-30T14:35:00"; null when not known. */
  savedAt: string | null;
  /** The stored audit id, e.g. "IDIR\JSMITH"; null when not known. */
  updatedBy: string | null;
}

/** The stale record a failed save reports, or null when it failed for another reason. */
export const staleRecordFrom = (error: unknown): StaleRecord | null => {
  const body = (error as { response?: { data?: Partial<StaleRecord> & { code?: string } } } | null)?.response?.data;
  return body?.code === 'STALE_RECORD' ? { savedAt: body.savedAt ?? null, updatedBy: body.updatedBy ?? null } : null;
};
