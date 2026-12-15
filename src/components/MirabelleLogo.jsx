import React from "react";
import "./MirabelleLogo.css";
import {
  SOLID_MARK_PARTS,
  SOLID_WORD_GLYPHS,
} from "@/components/mirabelleSolidLogo";

/* Lockup from the "Cluster, stem" design: three plums in three golds with a
   brown stem, beside "mirabelle" in Lexend SemiBold. The lettering is stored
   as outlines so the header never waits on (or swaps) a web font.

   The plums and the word are separate pictures laid out with CSS, so a second
   line (the header's version) can sit under the word with the plums spanning
   both. Each viewBox keeps half a unit of room around its ink so nothing is
   clipped when the browser rounds to whole pixels. Sizes come from
   --mirabelle-letters (height of the tall letters) in MirabelleLogo.css.

   Appearance > Logo can swap in the one-plum "solid" lockup instead. Both are
   drawn and CSS shows the one <html data-logo> names, so every copy of the
   logo follows the choice without listening to it. */
const WORDMARK =
  "M2.88 0V-21.78H8.52L8.65 -17.62L7.78 -17.46Q8.24 -18.53 9 -19.39Q9.76 -20.26 10.75 -20.88Q11.74 -21.49 12.85 -21.84Q13.96 -22.19 15.07 -22.19Q16.76 -22.19 18.12 -21.66Q19.48 -21.12 20.42 -19.99Q21.37 -18.86 21.91 -17.01L21 -17.09L21.29 -17.75Q21.82 -18.74 22.65 -19.56Q23.47 -20.38 24.5 -20.96Q25.53 -21.54 26.64 -21.86Q27.75 -22.19 28.82 -22.19Q31.38 -22.19 33.06 -21.19Q34.75 -20.18 35.6 -18.16Q36.44 -16.14 36.44 -13.22V0H30.59V-12.81Q30.59 -14.29 30.18 -15.24Q29.77 -16.18 28.99 -16.66Q28.21 -17.13 26.97 -17.13Q26.02 -17.13 25.22 -16.82Q24.42 -16.51 23.82 -15.96Q23.22 -15.4 22.89 -14.64Q22.56 -13.88 22.56 -13.01V0H16.68V-12.85Q16.68 -14.21 16.26 -15.17Q15.85 -16.14 15.07 -16.64Q14.29 -17.13 13.14 -17.13Q12.19 -17.13 11.39 -16.82Q10.58 -16.51 10.01 -15.96Q9.43 -15.4 9.1 -14.66Q8.77 -13.92 8.77 -13.05V0ZM40.64 0V-21.78H46.49V0ZM43.52 -26.23Q41.84 -26.23 40.89 -27.07Q39.94 -27.92 39.94 -29.44Q39.94 -30.84 40.91 -31.73Q41.88 -32.61 43.52 -32.61Q45.21 -32.61 46.16 -31.77Q47.11 -30.92 47.11 -29.44Q47.11 -28.04 46.14 -27.14Q45.17 -26.23 43.52 -26.23ZM50.89 0V-21.78H56.54L56.74 -14.78L55.75 -16.22Q56.25 -17.91 57.36 -19.29Q58.47 -20.67 59.97 -21.45Q61.48 -22.24 63.12 -22.24Q63.82 -22.24 64.48 -22.11Q65.14 -21.99 65.59 -21.82L64.03 -15.4Q63.58 -15.65 62.86 -15.83Q62.14 -16.02 61.39 -16.02Q60.41 -16.02 59.56 -15.67Q58.72 -15.32 58.1 -14.68Q57.48 -14.04 57.13 -13.18Q56.78 -12.31 56.78 -11.28V0ZM74.32 0.41Q71.61 0.41 69.42 -1.07Q67.24 -2.55 65.96 -5.11Q64.69 -7.66 64.69 -10.95Q64.69 -14.25 65.99 -16.8Q67.28 -19.35 69.51 -20.79Q71.73 -22.24 74.57 -22.24Q76.18 -22.24 77.51 -21.76Q78.85 -21.29 79.86 -20.46Q80.87 -19.64 81.57 -18.57Q82.27 -17.5 82.56 -16.26L81.32 -16.47V-21.78H87.13V0H81.24V-5.23L82.56 -5.35Q82.23 -4.2 81.49 -3.17Q80.75 -2.14 79.66 -1.34Q78.56 -0.54 77.21 -0.06Q75.85 0.41 74.32 0.41ZM75.93 -4.65Q77.58 -4.65 78.81 -5.44Q80.05 -6.22 80.73 -7.64Q81.41 -9.06 81.41 -10.95Q81.41 -12.81 80.73 -14.21Q80.05 -15.61 78.81 -16.41Q77.58 -17.21 75.93 -17.21Q74.32 -17.21 73.11 -16.41Q71.89 -15.61 71.19 -14.21Q70.49 -12.81 70.49 -10.95Q70.49 -9.06 71.19 -7.64Q71.89 -6.22 73.11 -5.44Q74.32 -4.65 75.93 -4.65ZM103.68 0.41Q102.24 0.41 100.88 0Q99.52 -0.41 98.41 -1.13Q97.3 -1.85 96.56 -2.78Q95.82 -3.71 95.61 -4.69L96.93 -5.19L96.64 -0.08H91.12V-30.47H97.01V-16.68L95.86 -17.13Q96.11 -18.12 96.81 -19.04Q97.51 -19.97 98.58 -20.69Q99.65 -21.41 100.92 -21.82Q102.2 -22.24 103.56 -22.24Q106.4 -22.24 108.64 -20.77Q110.89 -19.31 112.16 -16.76Q113.44 -14.21 113.44 -10.91Q113.44 -7.62 112.19 -5.06Q110.93 -2.51 108.71 -1.05Q106.48 0.41 103.68 0.41ZM102.28 -4.57Q103.93 -4.57 105.14 -5.37Q106.36 -6.18 107.06 -7.6Q107.76 -9.02 107.76 -10.91Q107.76 -12.76 107.08 -14.21Q106.4 -15.65 105.16 -16.43Q103.93 -17.21 102.28 -17.21Q100.64 -17.21 99.4 -16.43Q98.16 -15.65 97.49 -14.21Q96.81 -12.76 96.81 -10.91Q96.81 -9.02 97.49 -7.6Q98.16 -6.18 99.4 -5.37Q100.64 -4.57 102.28 -4.57ZM126.33 0.41Q122.79 0.41 120.13 -1.03Q117.48 -2.47 116.01 -4.98Q114.55 -7.49 114.55 -10.75Q114.55 -13.3 115.38 -15.4Q116.2 -17.5 117.68 -19.04Q119.16 -20.59 121.2 -21.43Q123.24 -22.28 125.63 -22.28Q127.85 -22.28 129.75 -21.45Q131.64 -20.63 133.02 -19.17Q134.4 -17.71 135.14 -15.71Q135.88 -13.71 135.8 -11.41L135.76 -9.59H118.26L117.31 -13.18H130.94L130.28 -12.44V-13.34Q130.2 -14.45 129.56 -15.34Q128.92 -16.22 127.94 -16.74Q126.95 -17.25 125.71 -17.25Q123.9 -17.25 122.64 -16.55Q121.39 -15.85 120.73 -14.49Q120.07 -13.14 120.07 -11.2Q120.07 -9.22 120.91 -7.78Q121.76 -6.34 123.3 -5.54Q124.85 -4.74 126.95 -4.74Q128.39 -4.74 129.58 -5.19Q130.78 -5.64 132.14 -6.75L134.94 -2.84Q133.74 -1.77 132.3 -1.05Q130.86 -0.33 129.34 0.04Q127.81 0.41 126.33 0.41ZM138.31 0V-30.47H144.16V0ZM148.28 0V-30.47H154.12V0ZM168.12 0.41Q164.58 0.41 161.93 -1.03Q159.27 -2.47 157.81 -4.98Q156.35 -7.49 156.35 -10.75Q156.35 -13.3 157.17 -15.4Q157.99 -17.5 159.48 -19.04Q160.96 -20.59 163 -21.43Q165.04 -22.28 167.42 -22.28Q169.65 -22.28 171.54 -21.45Q173.44 -20.63 174.81 -19.17Q176.19 -17.71 176.94 -15.71Q177.68 -13.71 177.59 -11.41L177.55 -9.59H160.05L159.11 -13.18H172.74L172.08 -12.44V-13.34Q171.99 -14.45 171.36 -15.34Q170.72 -16.22 169.73 -16.74Q168.74 -17.25 167.51 -17.25Q165.69 -17.25 164.44 -16.55Q163.18 -15.85 162.52 -14.49Q161.86 -13.14 161.86 -11.2Q161.86 -9.22 162.71 -7.78Q163.55 -6.34 165.1 -5.54Q166.64 -4.74 168.74 -4.74Q170.18 -4.74 171.38 -5.19Q172.57 -5.64 173.93 -6.75L176.73 -2.84Q175.54 -1.77 174.09 -1.05Q172.65 -0.33 171.13 0.04Q169.61 0.41 168.12 0.41Z";

/**
 * @param {{ children?: React.ReactNode }} props - optional line under the word
 */
export default function MirabelleLogo({ children }) {
  return (
    <span className="mirabelle-logo">
      <svg
        className="mirabelle-logo-mark mirabelle-logo-plums"
        viewBox="7.5 -0.25 83 94.75"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="48" cy="42" r="22" fill="#F7C948" />
        <circle cx="30" cy="72" r="22" fill="#F5B31E" />
        <circle cx="68" cy="72" r="22" fill="#E8961A" />
        <path
          className="mirabelle-logo-stem"
          d="M48 21 C48 14,50 8,55 3"
          fill="none"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
      </svg>
      <SolidMark />
      <span className="mirabelle-logo-text">
        <svg
          className="mirabelle-logo-word mirabelle-logo-plums"
          viewBox="2.58 -32.92 175.32 33.64"
          role="img"
          aria-label="Mirabelle"
          focusable="false"
        >
          <path className="mirabelle-logo-lettering" d={WORDMARK} />
        </svg>
        <SolidWord />
        {children}
      </span>
    </span>
  );
}

/* The one plum. Each piece carries both colours; CSS picks by theme. */
function SolidMark() {
  return (
    <svg
      className="mirabelle-logo-mark mirabelle-logo-solid"
      viewBox="3.5 2.5 137 175"
      aria-hidden="true"
      focusable="false"
    >
      {SOLID_MARK_PARTS.map((part) => (
        <path
          key={part.d}
          className="mirabelle-logo-solid-part"
          style={{ "--solid-dark": part.dark, "--solid-light": part.light }}
          fillRule={part.evenOdd ? "evenodd" : undefined}
          d={part.d}
        />
      ))}
    </svg>
  );
}

function SolidWord() {
  return (
    <svg
      className="mirabelle-logo-word mirabelle-logo-solid"
      viewBox="-0.5 -19.05 332.9 60.6"
      role="img"
      aria-label="Mirabelle"
      focusable="false"
    >
      <g className="mirabelle-logo-solid-lettering" fillRule="evenodd">
        {SOLID_WORD_GLYPHS.map((glyph) => (
          <path
            key={glyph.x}
            transform={`translate(${glyph.x} 0)`}
            d={glyph.d}
          />
        ))}
      </g>
    </svg>
  );
}
