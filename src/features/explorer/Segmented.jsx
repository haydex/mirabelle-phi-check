import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { shortcutProps } from "@/features/shortcuts";

// A button with a `tone` has its icon in that colour, and the whole button
// tinted with it once chosen (Explorer.css, `.explorer-tone`).
function buttonClass(item) {
  const classes = [];
  if (item.active) classes.push("is-active");
  if (item.tone) classes.push("explorer-tone", `is-${item.tone}`);
  return classes.length > 0 ? classes.join(" ") : undefined;
}

/**
 * A row of choices drawn as one control, one of them chosen. A button can
 * have an icon, a word, or both, and a count. Its key, if it has one, shows
 * in its tooltip and on the ? sheet, not on the button itself.
 *
 * @param {object} props
 * @param {Array<{
 *   id: string, label?: string, icon?: string, count?: number | null,
 *   tone?: string | null, active?: boolean, disabled?: boolean,
 *   title?: string, ariaLabel?: string, shortcut?: string,
 *   onClick: () => void,
 * }>} props.items `ariaLabel` names a button that shows only an icon
 * @param {string} props.label what a screen reader calls the group
 * @param {string} [props.className]
 */
export default function Segmented({ items, label, className }) {
  return (
    <div
      className={`explorer-seg${className ? ` ${className}` : ""}`}
      role="group"
      aria-label={label}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={buttonClass(item)}
          aria-pressed={item.active === undefined ? undefined : item.active}
          aria-label={item.ariaLabel}
          title={item.title}
          disabled={item.disabled}
          onClick={item.onClick}
          {...(item.shortcut ? shortcutProps(item.shortcut) : {})}
        >
          {item.icon && <MaterialIcon icon={item.icon} />}
          {item.label && <span>{item.label}</span>}
          {item.count != null && (
            <span className="explorer-seg__count">
              {item.count.toLocaleString()}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
