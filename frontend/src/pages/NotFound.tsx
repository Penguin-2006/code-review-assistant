import { Link } from "react-router-dom";

export function NotFound() {
  return (
    <div className="narrow">
      <h1>Page not found</h1>
      <Link to="/">Back to the home page</Link>
    </div>
  );
}
