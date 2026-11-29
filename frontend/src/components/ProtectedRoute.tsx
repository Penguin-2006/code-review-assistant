import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/auth";

export function ProtectedRoute() {
  const { token } = useAuth();
  const location = useLocation();
  if (!token) return <Navigate to="/" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
