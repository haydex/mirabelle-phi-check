/**
 * Takes a video out of an MPEG transport stream: the wrapping a recorder
 * gives a video for sending, and one of the two DICOM allows for an H.264
 * or HEVC video (the other is an MP4 file).
 *
 * A transport stream is packets of one length. Each belongs to one of the
 * streams it carries (pictures, sound, tables), told apart by a number.
 * Two tables say which stream is the video and what it is compressed as:
 * the first lists the programmes, and each programme's own table lists its
 * streams. The video's packets carry it in parcels, each with a short
 * header. Taken out of its packets and parcels, the video is a bare stream
 * (elementaryStream.js).
 */

const PACKET = 188;
const PACKET_MARK = 0x47;
// How a stream's packets may lie: one after another, each with four bytes
// before it (as discs hold them), or each with sixteen after it (for
// mending errors).
const LAYOUTS = Object.freeze([
  { lead: 0, stride: 188 },
  { lead: 4, stride: 192 },
  { lead: 0, stride: 204 },
]);
const PACKETS_THAT_MUST_AGREE = 5;

const PROGRAMMES_STREAM = 0;
const PROGRAMMES_TABLE = 0;
const STREAMS_TABLE = 2;
// The last four bytes of a table check the rest.
const TABLE_CHECK = 4;
// What a programme's table calls each kind of video.
const TYPE_OF_KIND = Object.freeze({ h264: 0x1b, hevc: 0x24, mpeg2: 0x02 });

// The fixed part of a parcel's header: the last of its nine bytes says how
// long the rest of the header is.
const PARCEL_HEAD = 9;

// The way the packets lie, or null for bytes that aren't a transport
// stream: the first few packets all begin with the same mark.
function packetLayoutOf(bytes) {
  const isLaidSo = ({ lead, stride }) => {
    const packets = Math.floor((bytes.length - lead) / stride);
    if (packets < 3) return false;
    const toCheck = Math.min(packets, PACKETS_THAT_MUST_AGREE);
    for (let packet = 0; packet < toCheck; packet += 1) {
      if (bytes[lead + packet * stride] !== PACKET_MARK) return false;
    }
    return true;
  };
  return LAYOUTS.find(isLaidSo) ?? null;
}

/** Whether these bytes are a transport stream. */
export const isTransportStream = (bytes) => packetLayoutOf(bytes) !== null;

// Where what a packet carries begins, past its header and any stuffing, or
// -1 for a packet that carries nothing.
function payloadStart(bytes, at) {
  const has = (bytes[at + 3] >> 4) & 3;
  if ((has & 1) === 0) return -1;
  if ((has & 2) === 0) return at + 4;
  return at + 5 + bytes[at + 4];
}

// Goes through the packets of the stream numbered `id` that carry
// something. `visit` is told where that lies, whether it begins a new unit
// (a table or a parcel), and whether it is scrambled. It returns true to
// stop. A packet out of step, or marked as damaged on the way, is passed
// over.
function eachPacketOf(bytes, { lead, stride }, id, visit) {
  for (let at = lead; at + PACKET <= bytes.length; at += stride) {
    const second = bytes[at + 1];
    const isWhole = bytes[at] === PACKET_MARK && (second & 0x80) === 0;
    if (!isWhole || (((second & 0x1f) << 8) | bytes[at + 2]) !== id) continue;
    const from = payloadStart(bytes, at);
    const to = at + PACKET;
    if (from < 0 || from >= to) continue;
    const startsUnit = (second & 0x40) !== 0;
    const isScrambled = (bytes[at + 3] & 0xc0) !== 0;
    if (visit(from, to, startsUnit, isScrambled)) return;
  }
}

// The first whole table of one kind that a stream carries, or null. A table
// may run over several packets. Where one begins, a byte says how far into
// the packet that is.
function firstTable(bytes, layout, id, kindOfTable) {
  let gathered = null;
  let table = null;
  eachPacketOf(bytes, layout, id, (from, to, startsTable) => {
    if (startsTable) {
      gathered = [...bytes.subarray(from + 1 + bytes[from], to)];
    } else if (gathered) {
      gathered.push(...bytes.subarray(from, to));
    }
    if (!gathered || gathered.length < 3) return false;
    const length = 3 + (((gathered[1] & 0x0f) << 8) | gathered[2]);
    if (gathered.length < length) return false;
    if (gathered[0] === kindOfTable) table = gathered.slice(0, length);
    else gathered = null;
    return table !== null;
  });
  return table;
}

// The table of programmes: which stream carries each programme's own table.
function streamsTableIds(programmes) {
  const ids = [];
  const end = programmes.length - TABLE_CHECK;
  for (let at = 8; at + 4 <= end; at += 4) {
    const programme = (programmes[at] << 8) | programmes[at + 1];
    // Programme 0 isn't one: it points at the network's table.
    if (programme !== 0) {
      ids.push(((programmes[at + 2] & 0x1f) << 8) | programmes[at + 3]);
    }
  }
  return ids;
}

// A programme's table: each of its streams, with what it is compressed as.
function streamsListed(table) {
  const streams = [];
  const end = table.length - TABLE_CHECK;
  let at = 12 + (((table[10] & 0x0f) << 8) | table[11]);
  while (at + 5 <= end) {
    streams.push({
      type: table[at],
      id: ((table[at + 1] & 0x1f) << 8) | table[at + 2],
    });
    at += 5 + (((table[at + 3] & 0x0f) << 8) | table[at + 4]);
  }
  return streams;
}

// The number of the stream that carries the video, or null where no
// programme lists one compressed as `kindName`.
function videoStreamId(bytes, layout, kindName) {
  const programmes = firstTable(
    bytes,
    layout,
    PROGRAMMES_STREAM,
    PROGRAMMES_TABLE,
  );
  if (!programmes) return null;
  for (const tableId of streamsTableIds(programmes)) {
    const table = firstTable(bytes, layout, tableId, STREAMS_TABLE);
    const video = table
      ? streamsListed(table).find(({ type }) => type === TYPE_OF_KIND[kindName])
      : null;
    if (video) return video.id;
  }
  return null;
}

// A parcel begins with a start code, and its header with two set bits.
const isParcelHead = (head) =>
  head[0] === 0 && head[1] === 0 && head[2] === 1 && (head[6] & 0xc0) === 0x80;

// Follows a stream's parcels packet by packet. Given what a packet carries,
// it says where the video's own bytes begin there, past the parcel's
// header: `to` where the packet holds none. A header may run over into the
// next packet, and what comes before the first parcel belongs to none.
function parcelFollower() {
  const head = new Uint8Array(PARCEL_HEAD);
  let isInParcel = false;
  let headSeen = 0;
  let headerLeft = 0;

  return function videoStartIn(bytes, from, to, startsParcel) {
    if (startsParcel) {
      isInParcel = true;
      headSeen = 0;
    }
    if (!isInParcel) return to;
    let at = from;
    if (headSeen < PARCEL_HEAD) {
      while (headSeen < PARCEL_HEAD && at < to) {
        head[headSeen] = bytes[at];
        headSeen += 1;
        at += 1;
      }
      if (headSeen < PARCEL_HEAD) return to;
      if (!isParcelHead(head)) {
        isInParcel = false;
        return to;
      }
      headerLeft = head[PARCEL_HEAD - 1];
    }
    const passed = Math.min(headerLeft, to - at);
    headerLeft -= passed;
    return at + passed;
  };
}

// How many bytes a stream's packets carry, parcels' headers and all: room
// enough for the video. Null for a scrambled stream, which can't be read.
function bytesCarried(bytes, layout, id) {
  let carried = 0;
  let isScrambled = false;
  eachPacketOf(bytes, layout, id, (from, to, startsUnit, scrambled) => {
    carried += to - from;
    isScrambled = scrambled;
    return isScrambled;
  });
  return isScrambled ? null : carried;
}

/**
 * @param {Uint8Array} bytes The whole transport stream.
 * @param {"h264" | "hevc" | "mpeg2"} kindName What the video's pictures are
 *   compressed as.
 * @returns {Uint8Array | null} The video as a bare stream, or null where
 *   the stream's tables list no such video, or the video is scrambled.
 */
export function videoOfTransportStream(bytes, kindName) {
  const layout = packetLayoutOf(bytes);
  if (!layout) return null;
  const id = videoStreamId(bytes, layout, kindName);
  if (id === null) return null;
  const room = bytesCarried(bytes, layout, id);
  if (room === null) return null;

  const video = new Uint8Array(room);
  const videoStartIn = parcelFollower();
  let filled = 0;
  eachPacketOf(bytes, layout, id, (from, to, startsParcel) => {
    const start = videoStartIn(bytes, from, to, startsParcel);
    video.set(bytes.subarray(start, to), filled);
    filled += to - start;
    return false;
  });
  return video.subarray(0, filled);
}
