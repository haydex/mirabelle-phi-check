import React from "react";
import { useLocation, useNavigate } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { shortcutProps, useShortcut } from "@/features/shortcuts";

import { explorerReturnFor } from "./explorerReturn";

import "./ExplorerCloseButton.css";

/**
 * The viewer's way back to the Explorer: shown in the header on an exam that
 * was opened from it (and on the rest of that review's exams), and nowhere
 * else. It leaves the exam as Next or the logo would: nothing is saved or
 * discarded by it. Its key is in the shortcut catalog ("Close and go back").
 */
export default function ExplorerCloseButton() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const explorerPath = explorerReturnFor(pathname);
  const goBack = () => {
    navigate(explorerPath);
    // The page changing is the answer.
    return false;
  };
  useShortcut("explorer.close", goBack, { enabled: Boolean(explorerPath) });

  if (!explorerPath) return null;
  return (
    <button
      type="button"
      className="explorer-close"
      title="Close this exam and go back to the Explorer"
      aria-label="Close this exam and go back to the Explorer"
      onClick={goBack}
      {...shortcutProps("explorer.close")}
    >
      <MaterialIcon icon="close" />
      <span className="explorer-close-label">Close</span>
    </button>
  );
}
