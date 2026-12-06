// verify-quotes: check that quotes from a model really appear in an agreement.
// Pure ESM, no dependencies, runs in Node and in the browser.

export const MIN_QUOTE_LENGTH = 25;
export const DEFAULT_MAX_CHARS = 60000;

const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u2032\u02BC]/;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033]/;
const DASHES = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/;
const WHITESPACE = /\s/;
const MARK = /\p{M}/u;

function mapChar(ch) {
  if (SINGLE_QUOTES.test(ch)) return "'";
  if (DOUBLE_QUOTES.test(ch)) return '"';
  if (DASHES.test(ch)) return "-";
  return ch;
}

/**
 * Normalise text for matching and keep an offset map back to the original.
 * Steps: NFKC (per base character plus its combining marks), straighten curly
 * quotes and dashes, collapse whitespace runs to one space, trim, lowercase.
 * Returns { text, starts, ends } where for each UTF-16 unit i of `text`,
 * original.slice(starts[i], ends[i]) is the original span that produced it.
 */
export function normalize(input) {
  const original = typeof input === "string" ? input : "";
  const n = original.length;
  const out = [];
  const starts = [];
  const ends = [];
  let pendingSpace = null; // [start, end] of the current whitespace run
  let i = 0;
  while (i < n) {
    const cp = original.codePointAt(i);
    let j = i + (cp > 0xffff ? 2 : 1);
    // Group combining marks with their base so NFKC can compose them.
    while (j < n) {
      const next = original.codePointAt(j);
      const nextCh = String.fromCodePoint(next);
      if (!MARK.test(nextCh)) break;
      j += next > 0xffff ? 2 : 1;
    }
    const cluster = original.slice(i, j);
    if (WHITESPACE.test(cluster[0]) && j - i === 1) {
      if (pendingSpace) pendingSpace[1] = j;
      else pendingSpace = [i, j];
      i = j;
      continue;
    }
    let piece = cluster.normalize("NFKC");
    // NFKC can itself yield whitespace (for example U+00A0 or U+3000 to space).
    if (piece.length === 1 && WHITESPACE.test(piece)) {
      if (pendingSpace) pendingSpace[1] = j;
      else pendingSpace = [i, j];
      i = j;
      continue;
    }
    if (pendingSpace) {
      if (out.length > 0) {
        out.push(" ");
        starts.push(pendingSpace[0]);
        ends.push(pendingSpace[1]);
      }
      pendingSpace = null;
    }
    let mapped = "";
    for (const ch of piece) mapped += mapChar(ch);
    mapped = mapped.toLowerCase();
    for (let k = 0; k < mapped.length; k++) {
      out.push(mapped[k]);
      starts.push(i);
      ends.push(j);
    }
    i = j;
  }
  return { text: out.join(""), starts, ends };
}

const NUMBERED = /^\s*(?:section\s+|article\s+)?(\d+(?:\.\d+)*)[.):]?\s+\S.{0,99}$/i;
const SECTION_WORD = /^\s*(section|article)\s+(\d+(?:\.\d+)*)\b[.:]?\s*.{0,99}$/i;

function isAllCapsHeading(line) {
  const t = line.trim();
  if (t.length < 3 || t.length > 80) return false;
  const letters = t.replace(/[^\p{L}]/gu, "");
  if (letters.length < 3) return false;
  return t === t.toUpperCase() && t !== t.toLowerCase();
}

/**
 * Split an agreement into sections by heading lines such as "4.2 Fees",
 * "Section 4: Fees", "3. Term" or "TERMINATION". Returns
 * [{ id, heading, start, end }] with offsets into the original text.
 */
export function splitSections(text) {
  const src = typeof text === "string" ? text : "";
  const heads = [];
  let pos = 0;
  const lines = src.split("\n");
  const seen = new Map();
  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, "");
    const trimmed = line.trim();
    if (trimmed) {
      let id = null;
      const sw = SECTION_WORD.exec(line);
      const nm = NUMBERED.exec(line);
      if (sw) id = sw[2];
      else if (nm && !/[.!?]$/.test(trimmed.replace(/^\S+\s+/, "")) ) id = nm[1];
      else if (isAllCapsHeading(line)) {
        id = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      }
      if (id) {
        const count = seen.get(id) || 0;
        seen.set(id, count + 1);
        heads.push({ id: count ? `${id}#${count + 1}` : id, heading: trimmed, start: pos });
      }
    }
    pos += rawLine.length + 1;
  }
  return heads.map((h, idx) => ({
    id: h.id,
    heading: h.heading,
    start: h.start,
    end: idx + 1 < heads.length ? heads[idx + 1].start : src.length,
  }));
}

/**
 * Cut an agreement at the last section boundary that fits in maxChars.
 * Falls back to a hard cut when no section ends inside the limit.
 */
export function truncateAtSection(text, maxChars = DEFAULT_MAX_CHARS) {
  const src = typeof text === "string" ? text : "";
  const sections = splitSections(src);
  if (src.length <= maxChars) {
    return {
      text: src,
      truncated: false,
      reviewedChars: src.length,
      lastSectionId: sections.length ? sections[sections.length - 1].id : null,
    };
  }
  let cut = -1;
  let lastId = null;
  for (const s of sections) {
    if (s.end <= maxChars) {
      cut = s.end;
      lastId = s.id;
    } else break;
  }
  if (cut <= 0) {
    // No complete section fits: hard cut, report the section it ends inside.
    const inside = sections.filter((s) => s.start < maxChars).pop();
    return {
      text: src.slice(0, maxChars),
      truncated: true,
      reviewedChars: maxChars,
      lastSectionId: inside ? inside.id : null,
    };
  }
  return { text: src.slice(0, cut), truncated: true, reviewedChars: cut, lastSectionId: lastId };
}

function sectionAt(sections, start) {
  let found = null;
  for (const s of sections) {
    if (s.start <= start && start < s.end) found = s;
    else if (s.start > start) break;
  }
  return found;
}

/**
 * Verify quotes against an agreement.
 * quotes: [{ id, text }]. Returns [{ id, found, reason?, section?, start?, end? }]
 * where start/end are offsets in the ORIGINAL agreement text (end exclusive).
 * A quote is found only if its normalised form is a contiguous substring of
 * the normalised agreement and has at least 25 normalised characters.
 */
export function verifyQuotes(agreementText, quotes) {
  const list = Array.isArray(quotes) ? quotes : [];
  const agreement = typeof agreementText === "string" ? agreementText : "";
  const norm = agreement ? normalize(agreement) : null;
  let sections = null;
  return list.map((q) => {
    const id = q && q.id;
    const raw = q && typeof q.text === "string" ? q.text : "";
    const nq = normalize(raw).text;
    if (!nq) return { id, found: false, reason: "empty" };
    if (nq.length < MIN_QUOTE_LENGTH) return { id, found: false, reason: "too_short" };
    if (!norm || !norm.text) return { id, found: false, reason: "not_found" };
    const idx = norm.text.indexOf(nq);
    if (idx < 0) return { id, found: false, reason: "not_found" };
    const start = norm.starts[idx];
    const end = norm.ends[idx + nq.length - 1];
    if (!sections) sections = splitSections(agreement);
    const sec = sectionAt(sections, start);
    const result = { id, found: true, start, end };
    if (sec) result.section = sec.id;
    return result;
  });
}
