import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ExamPicture } from "@/components/ExamPeek";
import MaterialIcon from "@/components/MaterialIcon";
import { problemOf } from "@/lib/connectionProblems";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";
import { numberIn } from "@/lib/openByNumber";
import { anchorOf, placePopover } from "@/lib/placePopover";

import "./NavigationNumber.css";

// No choice is marked.
const NONE = -1;

/**
 * The choices under the field, in order: what was found, the rest of it in the
 * explorer, and the typed number itself when it isn't among them. A review's
 * typed number comes first, since only some reviews are known here; an exam's
 * comes last, after the ones in this list.
 */
function choicesFor({ results, inExplorer }, text, name) {
  const number = numberIn(text);
  const listed = results.map((result) => ({ type: "result", ...result }));
  const rest = inExplorer ? [{ type: "explorer" }] : [];
  if (!number || results.some(({ id }) => id === number)) {
    return [...listed, ...rest];
  }
  const typed = [{ type: "number", id: number }];
  return name === "visual review"
    ? [...typed, ...listed]
    : [...listed, ...rest, ...typed];
}

/** What a choice says. */
function Choice({ choice, name, isCurrent }) {
  if (choice.type === "explorer") {
    return (
      <>
        <MaterialIcon icon="grid_view" />
        <span>{messages.navigation.showAllMatches}</span>
      </>
    );
  }
  if (choice.type === "number") {
    return (
      <>
        <MaterialIcon icon="arrow_forward" />
        <span>
          Open {name} <span className="iec-tile__id">{choice.id}</span>
        </span>
      </>
    );
  }
  return (
    <>
      {choice.kind ? (
        <ExamPicture kind={choice.kind} id={choice.id} />
      ) : (
        <MaterialIcon icon="history" />
      )}
      <span className="number-search__text">
        <span className="iec-tile__id">{choice.id}</span>
        <span className="number-search__line">
          {isCurrent ? `Open now · ${choice.line}` : choice.line}
        </span>
      </span>
    </>
  );
}

/**
 * The field a number turns into, with what it finds in a list under it. Enter
 * opens the marked choice, and the arrows move the mark. Escape, or a click
 * anywhere else, puts the number back, so nothing opens by accident.
 */
function NumberSearch({
  value,
  name,
  placeholder,
  hint,
  find,
  anchorRef,
  onOpenListed,
  onShowAll,
  onLookUp,
  onClose,
}) {
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const closedRef = useRef(false);
  const listId = useId();
  const [text, setText] = useState("");
  // Nothing is marked before anything is typed, so Enter then opens nothing.
  const [markedAt, setMarkedAt] = useState(NONE);
  const [checking, setChecking] = useState(false);
  const choices = choicesFor(find(text), text, name);
  const marked = choices[markedAt];

  useEffect(() => {
    closedRef.current = false;
    inputRef.current?.focus();
    return () => {
      closedRef.current = true;
    };
  }, []);

  // A popover, so the panel doesn't cut it. After every render: what it
  // lists, and so its size, changes as one types.
  useLayoutEffect(() => {
    const list = listRef.current;
    const anchor = anchorRef.current;
    if (!list || !anchor) return;
    if (!list.matches(":popover-open")) list.showPopover();
    list.style.setProperty("--room", `${anchor.offsetWidth}px`);
    placePopover(list, anchorOf(anchor));
  });

  // The field stays, with its text selected, to be typed over.
  const refuse = (message) => {
    notify.info(message);
    setChecking(false);
    inputRef.current?.select();
  };

  const lookUp = async (id) => {
    setChecking(true);
    try {
      // Closed while Posda was asked: the curator changed their mind.
      const open = await onLookUp(id);
      if (closedRef.current) return;
      if (!open) {
        refuse(messages.navigation.notFound(name, id));
        return;
      }
      onClose();
      open();
    } catch (error) {
      if (closedRef.current) return;
      refuse(
        problemOf(error)
          ? messages.navigation.lookupFailed(name, id)
          : messages.navigation.notFound(name, id),
      );
    }
  };

  const take = (choice) => {
    if (checking) return;
    if (choice.type === "explorer") {
      onClose();
      onShowAll(text);
    } else if (choice.id === value) {
      onClose();
    } else if (choice.type === "result" && onOpenListed) {
      onClose();
      onOpenListed(choice.id);
    } else {
      lookUp(choice.id);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    if (marked) take(marked);
    else if (text.trim()) refuse(messages.navigation.nothingFound(name));
    else onClose();
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || choices.length === 0) return;
    event.preventDefault();
    const from = markedAt === NONE && step < 0 ? 0 : markedAt;
    setMarkedAt((from + step + choices.length) % choices.length);
  };

  // Switching to another window, to copy a number, blurs the field too, but
  // leaves it the page's active element: it stays open for the paste.
  const closeUnlessAway = () => {
    if (document.activeElement !== inputRef.current) onClose();
  };

  return (
    <form className="navigation-number__form" onSubmit={submit}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        className="navigation-number__input"
        placeholder={placeholder}
        aria-label={messages.navigation.searchNumber(name)}
        aria-expanded={choices.length > 0}
        aria-controls={listId}
        aria-activedescendant={marked ? `${listId}-${markedAt}` : undefined}
        aria-busy={checking}
        readOnly={checking}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setMarkedAt(event.target.value.trim() ? 0 : NONE);
        }}
        onBlur={closeUnlessAway}
        onKeyDown={onKeyDown}
      />
      <div
        ref={listRef}
        id={listId}
        className="number-search"
        popover="manual"
        role="listbox"
        aria-label={`Found for ${name}`}
        // The field keeps the cursor, so a click isn't a click elsewhere.
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
      >
        {choices.length === 0 && (
          <span className="number-search__hint">
            {text.trim() ? messages.navigation.nothingFound(name) : hint}
          </span>
        )}
        {choices.map((choice, index) => (
          <div
            key={`${choice.type}:${choice.id ?? ""}`}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === markedAt}
            className={`number-search__choice is-${choice.type}`}
            onPointerMove={() => setMarkedAt(index)}
            onClick={() => take(choice)}
          >
            <Choice
              choice={choice}
              name={name}
              isCurrent={choice.id === value}
            />
          </div>
        ))}
      </div>
    </form>
  );
}

/**
 * A review's or exam's number in the Navigation panel, which is also the
 * search for another: a click turns it into a field with what it finds under
 * it. With Settings > Reviews > Search from the numbers off, it is only text.
 *
 * @param {object} props
 * @param {string | null} props.value the number on screen, if any
 * @param {string} props.name what it numbers: "visual review", "exam", "file"
 * @param {boolean} props.editable
 * @param {boolean} props.searching whether it is a field now
 * @param {(searching: boolean) => void} props.onSearching
 * @param {string} props.placeholder
 * @param {string} props.hint under the empty field, when it lists nothing
 * @param {(text: string) => { results: object[], inExplorer: boolean }}
 *   props.find what matches (navigationSearch.js)
 * @param {React.RefObject<HTMLElement>} props.anchorRef what the list goes
 *   under
 * @param {(id: string) => void} [props.onOpenListed] opens one it found;
 *   without it, those are looked up like a typed number
 * @param {(text: string) => void} [props.onShowAll]
 * @param {(id: string) => Promise<(() => void) | null>} props.onLookUp looks
 *   a number up, and gives back what opens it, or null when there is none
 */
export default function NavigationNumber({
  value,
  name,
  editable,
  searching,
  onSearching,
  ...search
}) {
  if (!editable) return value ?? "–";
  if (searching) {
    return (
      <NumberSearch
        value={value}
        name={name}
        onClose={() => onSearching(false)}
        {...search}
      />
    );
  }
  const label = messages.navigation.searchNumber(name);
  return (
    <button
      type="button"
      className="navigation-number"
      data-tip={label}
      aria-label={value ? `${name} ${value}. ${label}` : label}
      onClick={() => onSearching(true)}
    >
      {value ?? "–"}
    </button>
  );
}
