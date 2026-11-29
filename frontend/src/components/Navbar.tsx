import { Link, NavLink } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../hooks/auth";

export function Navbar() {
  const { user, token, signOut } = useAuth();
  return (
    <header className="navbar">
      <Link to="/" className="brand">
        <span aria-hidden="true">&lt;/&gt;</span> Code Review Assistant
      </Link>
      <nav>
        <NavLink to="/demo">Examples</NavLink>
        {token ? (
          <>
            <NavLink to="/dashboard">Dashboard</NavLink>
            <NavLink to="/reviews">Reviews</NavLink>
            <NavLink to="/playground">Playground</NavLink>
            <span className="user">
              {user?.avatar_url && <img src={user.avatar_url} alt="" width={24} height={24} />}
              {user?.login}
            </span>
            <button type="button" className="link-button" onClick={signOut}>
              Sign out
            </button>
          </>
        ) : (
          <a className="button small" href={api.signInUrl()}>
            Sign in with GitHub
          </a>
        )}
      </nav>
    </header>
  );
}
