import React from "react";
import { readFileSync } from "node:fs";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter, useNavigate } from "react-router-dom";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Header from "./Header";
const headerStyles = readFileSync("src/components/Header.css", "utf8");
const logoStyles = readFileSync("src/components/MirabelleLogo.css", "utf8");
const homeStyles = readFileSync("src/routes/home.css", "utf8");

vi.mock("./CacheStatus", () => ({
  default: () => <div id="cache-status">Cache</div>,
}));
vi.mock("@/components/AppearanceControl", () => ({
  default: () => <button className="appearance-control">Appearance</button>,
}));
vi.mock("@/features/safe-screenshot", () => ({
  SafeScreenshot: () => (
    <button className="safe-shot-trigger">Safe Screenshot</button>
  ),
}));
vi.mock("@/features/phi", () => ({
  PhiStatusChip: ({ fallback }) => fallback,
}));
// The Mask | Review switch asks Posda for the exam's masking status.
vi.mock("@/features/mask/MaskReviewSwitch", () => ({ default: () => null }));
// No Posda here to say who is signed in, so the account stays the plain label.
vi.mock("@/lib/posdaSession", async (importOriginal) => ({
  ...(await importOriginal()),
  loadAccount: vi.fn(),
}));

afterEach(cleanup);

function Navigation() {
  const navigate = useNavigate();
  return (
    <nav>
      {[
        ["Home", "/"],
        ["Mask", "/mask/iec/101"],
        ["Mask review", "/mask/review/iec/102"],
        ["DICOM", "/review/dicom/iec/103"],
        ["NIfTI", "/review/nifti/file/104"],
        ["Metadata", "/dump/105"],
        ["Messages", "/dev/messages"],
      ].map(([label, path]) => (
        <button key={path} onClick={() => navigate(path)}>
          {label}
        </button>
      ))}
    </nav>
  );
}

function setup(path = "/") {
  const state = {
    options: {
      view: "volume",
      title: "SENTINEL-PHI patient name",
      titleDetail:
        "SENTINEL-PHI · MRN 987654321 · DOB 1940-02-03 · /files/patient-name",
    },
  };
  const store = configureStore({ reducer: (current = state) => current });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Header />
        <Navigation />
      </MemoryRouter>
    </Provider>,
  );
  return screen.getByRole("banner");
}

describe("consistent PHI-conscious application header", () => {
  it("keeps the same dimensions when Home's stylesheet and page are present", () => {
    const header = setup();
    const app = header.parentElement;
    app.id = "app";
    const surface = document.createElement("main");
    surface.id = "home";
    app.append(surface);
    const sheet = document.createElement("style");
    sheet.textContent = `${logoStyles}\n${headerStyles}\n${homeStyles}`;
    document.head.append(sheet);
    const dimensions = () => ({
      barHeight: getComputedStyle(header).minHeight,
      brandWidth: getComputedStyle(header.querySelector("#logo")).width,
      // The logo takes its size from the plums' height and proportion.
      markHeight: getComputedStyle(header.querySelector(".mirabelle-logo-mark"))
        .height,
      markRatio: getComputedStyle(header.querySelector(".mirabelle-logo-mark"))
        .aspectRatio,
      titlePadding: getComputedStyle(header.querySelector("#title"))
        .paddingLeft,
    });
    try {
      const home = dimensions();
      expect(home.barHeight).toBeTruthy();
      expect(home.brandWidth).toBeTruthy();
      expect(home.markHeight).toBeTruthy();
      surface.id = "main";
      fireEvent.click(
        screen.getByRole("button", { name: "DICOM", exact: true }),
      );
      expect(dimensions()).toEqual(home);
    } finally {
      sheet.remove();
    }
  });

  it("updates workflow and browser titles on navigation without using stale exam content", () => {
    const header = setup();
    for (const [link, title] of [
      ["Mask", "Create a mask"],
      ["Mask review", "Review a mask"],
      ["DICOM", "DICOM review"],
      ["NIfTI", "NIfTI review"],
      ["Metadata", "DICOM metadata"],
      ["Messages", "Message preview"],
      ["Home", "Home"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name: link, exact: true }));
      expect(
        within(header).getByRole("heading", { name: title, exact: true }),
      ).toBeTruthy();
      expect(document.title).toBe(`${title} · Mirabelle`);
      expect(header.innerHTML).not.toContain("SENTINEL-PHI");
      expect(header.innerHTML).not.toContain("987654321");
      expect(header.innerHTML).not.toContain("1940-02-03");
      expect(header.innerHTML).not.toContain("patient-name");
    }
  });

  it("keeps the same controls and title structure on all pages", () => {
    const header = setup();
    for (const name of [
      "Home",
      "Mask",
      "Mask review",
      "DICOM",
      "NIfTI",
      "Metadata",
      "Messages",
    ]) {
      fireEvent.click(screen.getByRole("button", { name, exact: true }));
      expect(header.querySelectorAll(".header-title-row")).toHaveLength(1);
      expect(header.querySelectorAll(".header-subtitle")).toHaveLength(1);
      expect(header.querySelectorAll(".header-status")).toHaveLength(1);
      expect(
        within(header).getByRole("link", { name: "Mirabelle home" }),
      ).toBeTruthy();
      expect(
        within(header).getByRole("button", { name: "Safe Screenshot" }),
      ).toBeTruthy();
      expect(
        within(header).getByRole("button", { name: "Appearance" }),
      ).toBeTruthy();
      expect(
        within(header).getByLabelText("Curator workspace").textContent,
      ).toContain("Curator");
    }
  });

  it("shows text with the view icon and leaves only generic context on home", () => {
    const header = setup("/review/dicom/iec/SENTINEL-PHI");
    expect(within(header).getByText("3D volume")).toBeTruthy();
    expect(header.innerHTML).not.toContain("SENTINEL-PHI");
    fireEvent.click(screen.getByRole("button", { name: "Home", exact: true }));
    expect(header.querySelector(".header-view")).toBeNull();
    expect(
      within(header).getByText("Image de-identification workspace"),
    ).toBeTruthy();
    expect(header.querySelector(".header-title-detail")).toBeNull();
  });
});
