/**
 * Finds text that looks like PHI: dates, phone numbers, record numbers, names.
 *
 * Used on file names and paths, free-text DICOM tags, NIfTI header strings and
 * the DICOM dump. It leans towards flagging: the curator dismisses a false alarm
 * in a keystroke, but PHI that goes unflagged may never be looked at.
 */

// Word edges for text like "smith_john_19670102.nii", where \b wouldn't see the
// underscore as an edge. A dot before a number means a decimal ("2.5-5-10").
const START = "(?<![A-Za-z0-9.])";
const END = "(?![A-Za-z0-9])";
const MONTH_NAME =
  "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
const MONTH_NUMBER = "(?:0?[1-9]|1[0-2])";
const DAY_NUMBER = "(?:0?[1-9]|[12][0-9]|3[01])";
const YEAR = "(?:19|20)[0-9]{2}";

// Most specific first: an earlier pattern's match wins over a later overlap.
const PATTERNS = [
  { kind: "ssn", source: `${START}[0-9]{3}-[0-9]{2}-[0-9]{4}${END}` },
  { kind: "email", source: `[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\\.[A-Za-z0-9.-]+` },
  {
    kind: "phone",
    source: `${START}(?:\\+?1[-. ]?)?\\(?[0-9]{3}\\)?[-. ][0-9]{3}[-. ][0-9]{4}${END}`,
  },
  {
    kind: "identifier",
    source:
      "(?<![A-Za-z])(?:patient(?:'s)?[ _-]?(?:name|id)|pt[ _-]?name|dob|d\\.o\\.b\\.?|birth[ _-]?date|date[ _-]of[ _-]birth|mrn|mr[ ]?#|medical[ _-]record|ssn|acc(?:ession)?[ _-]?(?:no|num|number|#)?|name)[ ]*[:#=][ ]*[^ ,;]*",
    flags: "gi",
  },
  {
    kind: "date",
    source: `${START}${YEAR}[-/.]${MONTH_NUMBER}[-/.]${DAY_NUMBER}${END}`,
  },
  // Dots only with a four-digit year: "1.2.30" is far more often a version or
  // a spacing than a date.
  {
    kind: "date",
    source: `${START}${MONTH_NUMBER}[-/]${DAY_NUMBER}[-/](?:${YEAR}|[0-9]{2})${END}`,
  },
  {
    kind: "date",
    source: `${START}${MONTH_NUMBER}\\.${DAY_NUMBER}\\.${YEAR}${END}`,
  },
  {
    kind: "date",
    source: `${START}${YEAR}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])${END}`,
  },
  {
    kind: "date",
    source: `${START}${DAY_NUMBER}[- ]?${MONTH_NAME}[-, ]*(?:${YEAR}|[0-9]{2})${END}`,
    flags: "gi",
  },
  {
    kind: "date",
    source: `(?<![A-Za-z])${MONTH_NAME}\\.?[- ]${DAY_NUMBER},?[- ](?:${YEAR}|[0-9]{2})${END}`,
    flags: "gi",
  },
  // "Dr." and "Mr." but not "DR CHEST" or "MR BRAIN", where they name a modality.
  {
    kind: "name",
    source: "(?<![A-Za-z])(?:Dr|Mr|Mrs|Ms|Prof)\\.?[ ]+[A-Z][A-Za-z'-]+",
  },
  // A DICOM person name: "DOE^JOHN".
  { kind: "name", source: "[A-Za-z][A-Za-z'-]*\\^[A-Za-z][A-Za-z'^-]*" },
  { kind: "number", source: `${START}[0-9]{7,12}${END}` },
].map(({ kind, source, flags = "g" }) => ({
  kind,
  regex: new RegExp(source, flags),
}));

// A dotted run of numbers is a UID or a version, never a record number.
const UID_PATTERN = /[0-9]+(?:\.[0-9]+){3,}/g;

// Common first names, to catch "JOHN SMITH" and "smith_john.nii", which have no
// other tell. Anything that is also an imaging or everyday word (Mark, Ray, Max,
// Will, Grace, Rose, May, Art, Dawn) is left out on purpose: they would flag
// ordinary series descriptions on every exam.
const FIRST_NAMES = new Set(
  `james john robert michael william david richard joseph thomas charles
  christopher daniel matthew anthony donald steven paul andrew joshua kenneth
  kevin brian george edward ronald timothy jason jeffrey ryan jacob gary nicholas
  eric jonathan stephen larry justin scott brandon benjamin samuel gregory
  alexander patrick raymond dennis jerry tyler aaron jose adam nathan henry
  douglas zachary peter kyle walter ethan jeremy harold keith roger noah gerald
  carl terry sean austin arthur lawrence jesse dylan bryan jordan billy bruce
  albert willie gabriel logan alan juan wayne ralph randy eugene vincent russell
  elijah louis bobby philip johnny carlos miguel luis antonio mohammed muhammad
  ahmed mary patricia jennifer linda elizabeth barbara susan jessica sarah karen
  lisa nancy betty margaret sandra ashley kimberly emily donna michelle carol
  amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen
  angela shirley anna brenda pamela emma nicole helen samantha katherine
  christine debra rachel carolyn janet catherine maria heather diane ruth julie
  olivia joyce virginia victoria kelly lauren christina joan evelyn judith megan
  andrea cheryl hannah jacqueline martha gloria teresa sara madison frances
  kathryn janice jean abigail alice julia judy sophia denise danielle marilyn
  beverly isabella theresa diana natalie brittany charlotte marie kayla alexis
  lori fatima`.split(/\s+/),
);

const WORD_PATTERN = /[A-Za-z][A-Za-z'-]*/g;

function firstNameMatches(text) {
  const matches = [];
  for (const { 0: word, index } of text.matchAll(WORD_PATTERN)) {
    if (FIRST_NAMES.has(word.toLowerCase())) {
      matches.push({ kind: "name", start: index, end: index + word.length });
    }
  }
  return matches;
}

function patternMatches(text, { kind, regex }) {
  const matches = [];
  for (const match of text.matchAll(regex)) {
    matches.push({
      kind,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return matches;
}

function uidRanges(text) {
  return [...text.matchAll(UID_PATTERN)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function overlapsAny(match, ranges) {
  return ranges.some(
    (range) => match.start < range.end && range.start < match.end,
  );
}

/**
 * Text in `text` that looks like PHI, in reading order and never overlapping.
 *
 * @param {string} text
 * @returns {{kind: string, start: number, end: number}[]} `kind` is one of ssn,
 *   email, phone, identifier, date, name or number
 */
export function findPhiInText(text) {
  if (!text) return [];
  const uids = uidRanges(text);
  const found = [];
  for (const pattern of PATTERNS) {
    for (const match of patternMatches(text, pattern)) {
      const isUidPart =
        pattern.kind !== "identifier" && overlapsAny(match, uids);
      if (!isUidPart && !overlapsAny(match, found)) found.push(match);
    }
  }
  for (const match of firstNameMatches(text)) {
    if (!overlapsAny(match, found)) found.push(match);
  }
  return found.sort((a, b) => a.start - b.start);
}

// What each kind of match is called in the panel and tooltips.
const KIND_LABELS = {
  ssn: "a Social Security number",
  email: "an email address",
  phone: "a phone number",
  identifier: "a labelled identifier",
  date: "a date",
  name: "a name",
  number: "a record number",
};

/**
 * Describes matches for a curator: "Looks like a date and a name".
 *
 * @param {{kind: string}[]} matches from findPhiInText
 * @returns {string}
 */
export function describeMatches(matches) {
  const labels = [...new Set(matches.map(({ kind }) => KIND_LABELS[kind]))];
  if (labels.length === 0) return "";
  if (labels.length === 1) return `Looks like ${labels[0]}`;
  const last = labels.pop();
  return `Looks like ${labels.join(", ")} and ${last}`;
}

// How strongly a match suggests PHI. Dates and numbers turn up in innocent text
// more often than a name or an SSN does.
const STRONG_KINDS = new Set(["ssn", "email", "phone", "identifier", "name"]);

/**
 * @param {{kind: string}[]} matches from findPhiInText
 * @returns {"likely" | "possible"}
 */
export function severityOfMatches(matches) {
  return matches.some(({ kind }) => STRONG_KINDS.has(kind))
    ? "likely"
    : "possible";
}

/**
 * A short, stable, non-reversible fingerprint of a value (cyrb53). Finding ids
 * and saved decisions use it so that browser storage never holds the value.
 *
 * @param {string} value
 * @returns {string}
 */
export function fingerprint(value) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return hash.toString(36);
}
