/**
 * Minimal MP4 (ISO BMFF) header reader for reel uploads. It reads only the box
 * headers and the `moov` box through ranged reads, so the API never downloads
 * or decodes the video. No ffmpeg / ffprobe binary is needed.
 */

export type ReadRange = (
  start: number,
  endInclusive: number,
) => Promise<Buffer>;

export type Mp4HeaderInfo = {
  durationSeconds: number;
  /** Display width / height, with phone rotation metadata applied. */
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  videoTrackCount: number;
};

export type Mp4HeaderErrorCode =
  | 'NOT_MP4'
  | 'NOT_FASTSTART'
  | 'NO_VIDEO_TRACK'
  | 'MULTIPLE_VIDEO_TRACKS'
  | 'CORRUPT';

export class Mp4HeaderError extends Error {
  constructor(
    readonly code: Mp4HeaderErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** A `moov` larger than this is not a short reel; refuse to read it. */
const MAX_MOOV_BYTES = 16 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 32;
const BOX_HEADER_PROBE_BYTES = 16;

type BoxHeader = { type: string; size: number; headerSize: number };

type TrackInfo = {
  handler: string | null;
  codec: string | null;
  width: number;
  height: number;
  isRotated: boolean;
};

export async function readMp4Header(
  read: ReadRange,
  fileSize: number,
): Promise<Mp4HeaderInfo> {
  let position = 0;
  let isFirstBox = true;

  for (let i = 0; i < MAX_TOP_LEVEL_BOXES && position < fileSize; i++) {
    const probe = await read(
      position,
      Math.min(position + BOX_HEADER_PROBE_BYTES, fileSize) - 1,
    );
    let header: BoxHeader;
    try {
      header = readBoxHeader(probe, 0, fileSize - position);
    } catch (error) {
      if (isFirstBox) {
        throw new Mp4HeaderError('NOT_MP4', 'File is not an MP4 video');
      }
      throw error;
    }

    if (isFirstBox && header.type !== 'ftyp') {
      throw new Mp4HeaderError('NOT_MP4', 'File is not an MP4 video');
    }
    isFirstBox = false;

    if (header.type === 'mdat') {
      throw new Mp4HeaderError(
        'NOT_FASTSTART',
        'Video metadata must come before the media data (export with faststart)',
      );
    }

    if (header.type === 'moov') {
      if (header.size > MAX_MOOV_BYTES) {
        throw new Mp4HeaderError('CORRUPT', 'Video metadata is too large');
      }
      const moov = await read(position, position + header.size - 1);
      if (moov.length < header.size) {
        throw new Mp4HeaderError('CORRUPT', 'Video metadata is truncated');
      }
      return parseMoov(moov.subarray(header.headerSize, header.size));
    }

    position += header.size;
  }

  throw new Mp4HeaderError('CORRUPT', 'Video metadata not found');
}

function parseMoov(moov: Buffer): Mp4HeaderInfo {
  try {
    let durationSeconds: number | null = null;
    const tracks: TrackInfo[] = [];

    forEachChild(moov, (type, content) => {
      if (type === 'mvhd') {
        durationSeconds = parseMvhdDuration(content);
      } else if (type === 'trak') {
        tracks.push(parseTrak(content));
      }
    });

    if (durationSeconds === null) {
      throw new Mp4HeaderError('CORRUPT', 'Video duration not found');
    }

    const videoTracks = tracks.filter((track) => track.handler === 'vide');
    if (videoTracks.length === 0) {
      throw new Mp4HeaderError('NO_VIDEO_TRACK', 'File has no video track');
    }
    if (videoTracks.length > 1) {
      throw new Mp4HeaderError(
        'MULTIPLE_VIDEO_TRACKS',
        'Video must have exactly one video track',
      );
    }

    const video = videoTracks[0];
    const audio = tracks.find((track) => track.handler === 'soun');

    return {
      durationSeconds,
      width: video.isRotated ? video.height : video.width,
      height: video.isRotated ? video.width : video.height,
      videoCodec: video.codec ?? 'unknown',
      audioCodec: audio ? (audio.codec ?? 'unknown') : null,
      videoTrackCount: videoTracks.length,
    };
  } catch (error) {
    if (error instanceof Mp4HeaderError) {
      throw error;
    }
    // Out-of-range reads on malformed boxes.
    throw new Mp4HeaderError('CORRUPT', 'Video metadata is malformed');
  }
}

function parseMvhdDuration(content: Buffer) {
  const version = content.readUInt8(0);
  const timescale =
    version === 1 ? content.readUInt32BE(20) : content.readUInt32BE(12);
  const duration =
    version === 1
      ? Number(content.readBigUInt64BE(24))
      : content.readUInt32BE(16);
  if (timescale === 0) {
    throw new Mp4HeaderError('CORRUPT', 'Video timescale is invalid');
  }
  return duration / timescale;
}

function parseTrak(trak: Buffer): TrackInfo {
  const track: TrackInfo = {
    handler: null,
    codec: null,
    width: 0,
    height: 0,
    isRotated: false,
  };

  const walk = (container: Buffer) =>
    forEachChild(container, (type, content) => {
      switch (type) {
        case 'tkhd':
          parseTkhd(content, track);
          break;
        case 'hdlr':
          track.handler = content.toString('latin1', 8, 12);
          break;
        case 'stsd':
          // version/flags (4) + entry_count (4), then the first sample entry box.
          track.codec = content.toString('latin1', 12, 16);
          break;
        case 'mdia':
        case 'minf':
        case 'stbl':
          walk(content);
          break;
        default:
          break;
      }
    });

  walk(trak);
  return track;
}

function parseTkhd(content: Buffer, track: TrackInfo) {
  const version = content.readUInt8(0);
  const matrixOffset = version === 1 ? 52 : 40;
  const widthOffset = matrixOffset + 36;

  // 16.16 fixed point. A zero `a` with a non-zero `b` is a 90 / 270 degree rotation.
  const a = content.readInt32BE(matrixOffset);
  const b = content.readInt32BE(matrixOffset + 4);
  track.isRotated = a === 0 && b !== 0;
  track.width = Math.round(content.readUInt32BE(widthOffset) / 65536);
  track.height = Math.round(content.readUInt32BE(widthOffset + 4) / 65536);
}

function forEachChild(
  container: Buffer,
  visit: (type: string, content: Buffer) => void,
) {
  let offset = 0;
  while (offset + 8 <= container.length) {
    const header = readBoxHeader(container, offset, container.length - offset);
    if (offset + header.size > container.length) {
      throw new Mp4HeaderError('CORRUPT', `Box ${header.type} is truncated`);
    }
    visit(
      header.type,
      container.subarray(offset + header.headerSize, offset + header.size),
    );
    offset += header.size;
  }
}

function readBoxHeader(
  buffer: Buffer,
  offset: number,
  remaining: number,
): BoxHeader {
  if (buffer.length - offset < 8) {
    throw new Mp4HeaderError('CORRUPT', 'Unexpected end of video file');
  }
  const size32 = buffer.readUInt32BE(offset);
  const type = buffer.toString('latin1', offset + 4, offset + 8);

  let size = size32;
  let headerSize = 8;
  if (size32 === 1) {
    if (buffer.length - offset < 16) {
      throw new Mp4HeaderError('CORRUPT', 'Unexpected end of video file');
    }
    size = Number(buffer.readBigUInt64BE(offset + 8));
    headerSize = 16;
  } else if (size32 === 0) {
    // Box runs to the end of its container / file.
    size = remaining;
  }

  if (size < headerSize || size > remaining) {
    throw new Mp4HeaderError('CORRUPT', `Box ${type} has an invalid size`);
  }
  return { type, size, headerSize };
}
