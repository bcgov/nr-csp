import type { UseQueryResult } from '@tanstack/react-query';

// Wait for the first response on each visit, even when offline. Later focus refreshes
// keep the current view in place so the user can continue reading it.
export const awaitingFreshSubmission = (
  query: Pick<UseQueryResult, 'isFetchedAfterMount' | 'isFetching' | 'isPaused'>,
): boolean => !query.isFetchedAfterMount && (query.isFetching || query.isPaused);
