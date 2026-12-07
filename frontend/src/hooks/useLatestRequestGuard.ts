import { useCallback, useEffect, useRef } from 'react';

/**
 * Port of LEXIS's useLatestRequestGuard. Each call to the returned function starts a request
 * and returns a check that stays true only until a newer request starts or the component unmounts.
 */
export const useLatestRequestGuard = (): (() => () => boolean) => {
  const requestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  return useCallback(() => {
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    return () => requestIdRef.current === requestId;
  }, []);
};
