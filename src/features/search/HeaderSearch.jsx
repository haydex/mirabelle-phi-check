/**
 * The title bar's search: one field that finds, on the page on screen, the
 * review's exams, the tools and actions with their keys, the settings and
 * side panels, the assistant's help topics, and the open exam's details.
 * Ctrl/⌘+K or / puts the cursor in it; arrows and Enter pick a result.
 *
 * Results are built in the browser from what the page already shows
 * (searchResults.js). The query and the results are never stored or sent.
 */
import React, {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useDispatch } from "react-redux";
import { useLocation } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import useShortcut from "@/features/shortcuts/useShortcut";
import { shortcutKeys } from "@/features/shortcuts/shortcuts";
import {
  getShortcutsVersion,
  subscribeShortcuts,
} from "@/features/shortcuts/shortcutRegistry";

import { searchGroups } from "./searchResults";
import { getSearchSourcesVersion, subscribeSearchSources } from "./searchStore";

import "./HeaderSearch.css";

const HINT =
  "Search this review's exams, tools, settings, panels, help and the exam's details.";

/** Closes the results on a pointer press outside the search. */
function useCloseOnOutside(open, setOpen, containerRef) {
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, setOpen, containerRef]);
}

function ResultRow({ result, optionId, selected, onHover, onChoose }) {
  return (
    <div
      role="option"
      id={optionId}
      aria-selected={selected}
      className={`header-search-result${result.examText ? " header-search-result--exam" : ""}`}
      onPointerMove={onHover}
      // Keep the cursor in the field, so arrows still work after a click.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onChoose}
    >
      <MaterialIcon icon={result.icon} />
      <span className="header-search-label">{result.label}</span>
      <span className="header-search-meta">{result.meta}</span>
      {result.keys?.length > 0 && (
        <span className="header-search-keys">
          {result.keys.map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
        </span>
      )}
    </div>
  );
}

export default function HeaderSearch() {
  const dispatch = useDispatch();
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();
  const sourcesVersion = useSyncExternalStore(
    subscribeSearchSources,
    getSearchSourcesVersion,
  );
  const shortcutsVersion = useSyncExternalStore(
    subscribeShortcuts,
    getShortcutsVersion,
  );

  // The versions and the path say when what's on the page has changed.
  const groups = useMemo(
    () => (open ? searchGroups(query, { dispatch }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, query, dispatch, sourcesVersion, shortcutsVersion, pathname],
  );
  const results = groups.flatMap((group) => group.results);
  const optionId = (index) => `${listId}-option-${index}`;

  useCloseOnOutside(open, setOpen, containerRef);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    document
      .getElementById(optionId(active))
      ?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const focusSearch = () => {
    inputRef.current?.focus();
    inputRef.current?.select();
    setOpen(true);
    return false;
  };
  useShortcut("search.open", focusSearch);
  // The Explorer page has its own search on "/".
  useShortcut("search.slash", focusSearch, {
    enabled: !pathname.startsWith("/explore"),
  });

  function close() {
    setOpen(false);
    inputRef.current?.blur();
  }

  function choose(result) {
    setQuery("");
    close();
    result.run();
  }

  function onKeyDown(event) {
    // The review pages' single-letter keys must not act on what's typed here.
    event.stopPropagation();
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      // Already here: keep the browser's own ⌘K / Ctrl+K out of it.
      event.preventDefault();
      inputRef.current?.select();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (index + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results[active]) choose(results[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (query) setQuery("");
      else close();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  const showsList = open && query.trim() !== "";
  let index = -1;

  return (
    <div className="header-search" ref={containerRef} role="search">
      <div className="header-search-field">
        <MaterialIcon icon="search" />
        <input
          ref={inputRef}
          type="search"
          placeholder="Search"
          aria-label="Search this page"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showsList}
          aria-controls={listId}
          aria-activedescendant={
            showsList && results[active] ? optionId(active) : undefined
          }
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        <kbd className="header-search-key" aria-hidden="true">
          {shortcutKeys("search.open")[0]}
        </kbd>
      </div>
      {open && (
        <div
          className="header-search-results"
          id={listId}
          role="listbox"
          aria-label="Search results"
        >
          {!showsList && <p className="header-search-empty">{HINT}</p>}
          {showsList && groups.length === 0 && (
            <p className="header-search-empty">Nothing on this page matches.</p>
          )}
          {showsList &&
            groups.map((group) => (
              <div
                key={group.id}
                role="group"
                aria-labelledby={`${listId}-${group.id}`}
                className="header-search-group"
              >
                <div
                  id={`${listId}-${group.id}`}
                  className="header-search-group-title"
                >
                  {group.title}
                </div>
                {group.results.map((result) => {
                  index += 1;
                  const own = index;
                  return (
                    <ResultRow
                      key={result.key}
                      result={result}
                      optionId={optionId(own)}
                      selected={own === active}
                      onHover={() => setActive(own)}
                      onChoose={() => choose(result)}
                    />
                  );
                })}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
