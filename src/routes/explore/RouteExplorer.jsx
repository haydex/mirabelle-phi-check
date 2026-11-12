import React, { useLayoutEffect } from "react";
import { useDispatch } from "react-redux";

import { ExplorerLibrary } from "@/features/explorer";
import { setLoading, setTitle, setTitleDetail } from "@/features/optionSlice";

/**
 * What every Explorer page does on opening: names itself, and takes down
 * the loading spinner. The viewer's close button can leave an exam while it
 * is still loading, and with no viewer on the page that spinner would cover
 * the whole window.
 */
export function useExplorerPage() {
  const dispatch = useDispatch();
  useLayoutEffect(() => {
    dispatch(setTitle("Explorer"));
    dispatch(setTitleDetail(null));
    dispatch(setLoading(false));
  }, [dispatch]);
}

export default function RouteExplorer() {
  useExplorerPage();
  return <ExplorerLibrary />;
}
