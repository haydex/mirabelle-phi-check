/**
 * The title bar's bell: a red count of unread notifications, and a list of
 * them under it. Each can be deleted, or all at once with Clear all. What
 * fills the list is lib/notificationLog (every toast, and notify.add).
 *
 * Notifications count as read once the list has been opened and closed, so
 * the ones that came in since last time keep their red dot while it is open.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";
import {
  clearNotifications,
  markAllNotificationsRead,
  removeNotification,
  useNotifications,
} from "@/lib/notificationLog";

import "./notifications.css";

const copy = messages.notifications;

const KIND_ICON = { success: "check_circle", info: "info", error: "error" };
// The badge's widest count; more reads as "9+".
const BADGE_MAX = 9;
// Room kept between the panel and the bell, and the window's edges.
const GAP = 8;

export default function NotificationsButton() {
  const { list, unread } = useNotifications();
  const [placement, setPlacement] = useState(null);
  const open = placement !== null;
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();

  const close = () => {
    setPlacement(null);
    markAllNotificationsRead();
  };
  const toggle = () => {
    if (open) close();
    else setPlacement(placeUnder(buttonRef.current));
  };
  useDismiss({ open, close, buttonRef, panelRef });
  useFollowButton({ open, setPlacement, buttonRef });

  return (
    <>
      <button
        type="button"
        className="notifications-button"
        ref={buttonRef}
        data-tip={copy.title}
        aria-label={copy.buttonLabel(unread)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
      >
        <MaterialIcon icon="notifications" />
        {unread > 0 && <UnreadBadge count={unread} />}
      </button>
      {open && (
        <NotificationsPanel
          id={panelId}
          panelRef={panelRef}
          placement={placement}
          list={list}
        />
      )}
    </>
  );
}

function UnreadBadge({ count }) {
  return (
    <span className="notifications-badge" aria-hidden="true">
      {count > BADGE_MAX ? `${BADGE_MAX}+` : count}
    </span>
  );
}

/**
 * Where the panel goes: under the bell, its right edge on the bell's, or
 * above it and from its left edge when Full screen's Dock has put the bar at
 * the bottom or on the left of the window.
 */
function placeUnder(button) {
  const rect = button.getBoundingClientRect();
  const placement = {};
  if (rect.top > window.innerHeight / 2) {
    placement.bottom = window.innerHeight - rect.top + GAP;
  } else {
    placement.top = rect.bottom + GAP;
  }
  if (rect.left < window.innerWidth / 2) {
    placement.left = Math.max(GAP, rect.left);
  } else {
    placement.right = Math.max(GAP, window.innerWidth - rect.right);
  }
  return placement;
}

// The bell moves when the window is resized, and the panel goes with it.
function useFollowButton({ open, setPlacement, buttonRef }) {
  useEffect(() => {
    if (!open) return undefined;
    const onResize = () => setPlacement(placeUnder(buttonRef.current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, setPlacement, buttonRef]);
}

// Closes on a press outside the bell and the panel, and on Escape, which also
// hands the focus back to the bell (as the account menu does).
function useDismiss({ open, close, buttonRef, panelRef }) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return undefined;
    const isInside = (target) =>
      buttonRef.current?.contains(target) || panelRef.current?.contains(target);
    const onPointerDown = (event) => {
      if (!isInside(event.target)) closeRef.current();
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeRef.current();
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, buttonRef, panelRef]);
}

function NotificationsPanel({ id, panelRef, placement, list }) {
  return (
    <section
      id={id}
      ref={panelRef}
      className="notifications-panel"
      style={placement}
      role="dialog"
      aria-label={copy.title}
    >
      <div className="notifications-panel__head">
        <h2 className="notifications-panel__title">{copy.title}</h2>
        {list.length > 0 && (
          <button
            type="button"
            className="notifications-panel__clear"
            onClick={clearNotifications}
          >
            {copy.clearAll}
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <p className="notifications-panel__empty">{copy.empty}</p>
      ) : (
        <ul className="notifications-list">
          {list.map((entry) => (
            <NotificationRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </section>
  );
}

function NotificationRow({ entry }) {
  const { id, kind, message, detail, time, read } = entry;
  return (
    <li
      className={`notification notification--${kind}${read ? "" : " is-unread"}`}
    >
      <MaterialIcon
        icon={KIND_ICON[kind] ?? KIND_ICON.info}
        className="notification__icon"
        title={copy.kind[kind] ?? copy.kind.info}
      />
      <div className="notification__text">
        <p className="notification__message">{message}</p>
        {detail && <p className="notification__detail">{detail}</p>}
        <time className="notification__time" dateTime={toIsoTime(time)}>
          {formatTime(time)}
        </time>
      </div>
      <button
        type="button"
        className="notification__remove"
        aria-label={copy.remove}
        onClick={() => removeNotification(id)}
      >
        <MaterialIcon icon="close" />
      </button>
    </li>
  );
}

function toIsoTime(time) {
  return new Date(time).toISOString();
}

// The clock time, with the day too once it isn't today.
function formatTime(time) {
  const date = new Date(time);
  const clock = { hour: "2-digit", minute: "2-digit" };
  if (date.toDateString() === new Date().toDateString()) {
    return date.toLocaleTimeString([], clock);
  }
  return date.toLocaleString([], { month: "short", day: "numeric", ...clock });
}
