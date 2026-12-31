/** Why a search failed: the first message in the backend's refusal, or a generic one when it gave none. */
export const searchErrorMessage = (error: unknown): string => {
  const body = (error as { response?: { data?: { errors?: { message?: string }[]; message?: string } } } | null)
    ?.response?.data;
  return body?.errors?.[0]?.message ?? body?.message ?? 'Failed to load results. Please try again.';
};
