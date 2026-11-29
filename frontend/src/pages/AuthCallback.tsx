import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/auth";

export function AuthCallback() {
  const location = useLocation();
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get("token");
  const error = params.get("error");

  useEffect(() => {
    if (!token) return;
    signIn(token);
    navigate("/dashboard", { replace: true });
  }, [token, signIn, navigate]);

  if (token) return <p className="loading">Signing you in…</p>;
  return (
    <div className="narrow">
      <h1>Sign-in failed</h1>
      <p role="alert">{error ?? "No sign-in information was received."}</p>
      <Link to="/">Back to the home page</Link>
    </div>
  );
}
