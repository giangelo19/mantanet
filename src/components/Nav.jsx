import { NavLink } from "react-router-dom";
import { ROUTES } from "../routes.js";
import Logo from "./Logo.jsx";

export default function Nav() {
  return (
    <header className="bar">
      <div className="bar-in wrap">
        <span className="brand">
          <Logo />
          MantaNet
        </span>
        <nav className="links">
          {ROUTES.map((r) => (
            <NavLink
              key={r.key}
              to={r.path}
              end={r.path === "/"}
              className={({ isActive }) => (isActive ? "active" : undefined)}
              aria-current={undefined}
            >
              {r.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
