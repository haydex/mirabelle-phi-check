import React from "react";

import MaterialIcon from "@/components/MaterialIcon";

/**
 * An icon on a soft patch of its colour: what marks a list, a workflow, a
 * format or a message on the Explorer's pages.
 *
 * @param {object} props
 * @param {string} props.icon a Material Symbols name
 * @param {string | null} [props.tone] a colour of Explorer.css ("blue"…)
 * @param {"large"} [props.size]
 * @param {string} [props.title] what it stands for, if nothing beside it says
 */
export default function ExplorerGlyph({ icon, tone, size, title }) {
  const classes = ["explorer-glyph"];
  if (tone) classes.push("explorer-tone", `is-${tone}`);
  if (size) classes.push(`is-${size}`);
  return (
    <span className={classes.join(" ")}>
      <MaterialIcon icon={icon} title={title} />
    </span>
  );
}
