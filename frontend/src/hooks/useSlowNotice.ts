import { useEffect, useState } from "react";

export const useSlowNotice = (loading: boolean, delayMs = 4000): boolean => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), delayMs);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading, delayMs]);
  return loading && slow;
};
