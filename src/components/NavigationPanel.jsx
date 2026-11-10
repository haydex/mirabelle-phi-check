import React from "react";
import { useDispatch } from "react-redux";
import MaterialButtonSet from "@/components/MaterialButtonSet";
import MaterialIcon from "@/components/MaterialIcon";
import { setCompactPanel } from "@/features/presentationSlice";

import "./NavigationPanel.css";

function NavigationPanel({
  onNext = () => {},
  onPrevious = () => {},
  hasNext = true,
  hasPrevious = true,
  currentId,
  idLabel = "IEC",
}) {
  const dispatch = useDispatch();
  const navigateExam = (action) => () => {
    dispatch(setCompactPanel(null));
    action();
  };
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

  // The IEC Explorer, the rest of the way to move between exams, is a panel
  // of its own that curators can move apart from this one.
  return (
    <div
      id="navigation-panel"
      className="side-panel"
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
        labels={{ Previous: "Previous", Next: "Next" }}
      />
    </div>
  );
}

export default NavigationPanel;
