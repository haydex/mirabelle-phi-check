/**
 * A simple component to display a Material Icon
 */
import React from "react";

import "./MaterialIcon.css";

function MaterialIcon({ icon, className, title }) {
  return (
    <span
      className={`material-symbols-rounded${className ? ` ${className}` : ""}`}
      title={title}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {icon}
    </span>
  );
}

export default MaterialIcon;
