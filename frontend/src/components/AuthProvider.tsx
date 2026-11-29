import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, onUnauthorized, tokenStore } from "../api/client";
import { AuthContext } from "../hooks/auth";

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => tokenStore.get());

  const me = useQuery({ queryKey: ["me", token], queryFn: api.me, enabled: Boolean(token), staleTime: Infinity });

  const signIn = useCallback((newToken: string) => {
    tokenStore.set(newToken);
    setToken(newToken);
  }, []);

  const signOut = useCallback(() => {
    tokenStore.clear();
    setToken(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => onUnauthorized(signOut), [signOut]);

  const value = useMemo(
    () => ({ token, user: me.data?.user ?? null, loading: Boolean(token) && me.isPending, signIn, signOut }),
    [token, me.data, me.isPending, signIn, signOut]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
