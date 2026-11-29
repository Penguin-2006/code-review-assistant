import { createContext, useContext } from "react";
import type { User } from "../api/types";

export interface AuthState {
  token: string | null;
  user: User | null;
  loading: boolean;
  signIn: (token: string) => void;
  signOut: () => void;
}

export const AuthContext = createContext<AuthState | null>(null);

export const useAuth = (): AuthState => {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
};
