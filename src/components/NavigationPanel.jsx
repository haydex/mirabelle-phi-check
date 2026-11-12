import React, { useContext } from "react";
import { useDispatch } from "react-redux";
import MaterialButtonSet from "@/components/MaterialButtonSet";
import MaterialIcon from "@/components/MaterialIcon";
import { IecExplorerContext, examIdOf } from "@/components/IecExplorerContext";
import { setCompactPanel } from "@/features/presentationSlice";

import "./NavigationPanel.css";

/**
 * The first and last exam of the VR's list, for the First and Last buttons.
 * Only a VR page has a list (it sets IecExplorerContext); a single exam's page
 * gets null, and neither button. Both ends are null while the list loads.
 */
function useListEnds() {
  const explorer = useContext(IecExplorerContext);
  if (!explorer?.onSelect) return null;
  const ids = Array.isArray(explorer.items)
    ? explorer.items.map(examIdOf).filter(Boolean)
    : [];
  return {
    first: ids[0] ?? null,
    last: ids.at(-1) ?? null,
    current: explorer.currentId == null ? null : String(explorer.currentId),
    // The route's own move to an exam, with the same reset as Next.
    open: explorer.onSelect,
  };
}

function NavigationPanel({
  onNext = () => {},
  onPrevious = () => {},
  hasNext = true,
  hasPrevious = true,
  currentId,
  idLabel = "IEC",
}) {
  const dispatch = useDispatch();
  const ends = useListEnds();
  const navigateExam = (action) => () => {
    dispatch(setCompactPanel(null));
    action();
  };
  // Already there, or the list not loaded yet: nothing to do.
  const openEnd = (id) => () => {
    if (!id || id === ends.current) return;
    dispatch(setCompactPanel(null));
    ends.open(id);
  };
  const endButton = (name, id, icon, shortcut) => ({
    name,
    shortcut,
    icon,
    action: openEnd(id),
    dimmed: !id || id === ends.current,
  });

  const navButtons = [
    {
      name: "Previous",
      shortcut: "nav.previous",
      icon: "arrow_back",
      action: navigateExam(onPrevious),
      dimmed: !hasPrevious,
    },
    {
      name: "Next",
      shortcut: "nav.next",
      icon: "arrow_forward",
      action: navigateExam(onNext),
      dimmed: !hasNext,
    },
  ];
  if (ends) {
    navButtons.unshift(
      endButton("First", ends.first, "first_page", "nav.first"),
    );
    navButtons.push(endButton("Last", ends.last, "last_page", "nav.last"));
  }

  // The IEC Explorer, the rest of the way to move between exams, is a panel
  // of its own that curators can move apart from this one.
  return (
    <div
      id="navigation-panel"
      className={`side-panel${ends ? " has-list-ends" : ""}`}
      data-curator-target="navigation"
    >
      <h2 id="title">
        <MaterialIcon icon="folder_open" />
        <span>Navigation</span>
        {currentId && (
          // Keyed by exam so it remounts, and motion.css slides it in, on
          // every move to another exam.
          <span className="navigation-id" key={currentId}>
            {idLabel} {currentId}
          </span>
        )}
      </h2>
      <MaterialButtonSet
        buttonConfig={navButtons}
        noRemember={true}
        // First and Last are icons only (NavigationPanel.css).
        labels={{ First: "", Previous: "Previous", Next: "Next", Last: "" }}
      />
    </div>
  );
}

export default NavigationPanel;
