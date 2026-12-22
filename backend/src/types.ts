export interface BackendConfig {
  port: number;
  host: string;
  publicUrl: string;
  appSecret: string;
  jwtSecret: string;
  jwtPreviousSecret: string;
  corsOrigins: string[];
  ytdlpBin: string;
  ffmpegBin: string;
  resolveTimeoutMs: number;
  streamTimeoutMs: number;
  maxFileBytes: number;
  maxConcurrentStreams: number;
  maxConcurrentResolves: number;
  ratePerMinute: number;
  clientIpHeader: string;
  freeMaxVideoHeight: number;
  freeMaxAudioBitrate: number;
  extractorVersion: string;
  tokenTtlSeconds: number;
  infoCacheSeconds: number;
  directHosts: string[];
  emailProvider: 'console' | 'resend';
  resendApiKey: string;
  emailFrom: string;
  appPublicUrl: string;
  tiktokClientKey: string;
  tiktokClientSecret: string;
  tiktokRedirectUri: string;
  tiktokPortabilityScope: 'portability.postsandprofile.single' | 'portability.postsandprofile.ongoing';
}

export interface YtdlpFormat {
  format_id?: string;
  url?: string;
  protocol?: string;
  has_drm?: boolean;
  ext?: string;
  format_note?: string;
  vcodec?: string;
  acodec?: string;
  height?: number;
  width?: number;
  tbr?: number;
  vbr?: number;
  abr?: number;
  filesize?: number;
  filesize_approx?: number;
  http_headers?: Record<string, string>;
}

export interface YtdlpInfo {
  id?: string;
  title?: string;
  duration?: number;
  thumbnail?: string;
  formats?: YtdlpFormat[];
  thumbnails?: Array<{ url?: string; width?: number; height?: number }>;
  entries?: Array<{
    id?: string;
    title?: string;
    url?: string;
    ext?: string;
    thumbnail?: string;
    formats?: YtdlpFormat[];
  }>;
}

export interface StreamSelection {
  video: YtdlpFormat & { url: string };
  audio: (YtdlpFormat & { url: string }) | null;
  progressive: boolean;
}

export interface ResolveFormat {
  id: string;
  mediaType: 'video' | 'audio' | 'image';
  height: number | null;
  bitrate?: number | null;
  sizeBytes: number | null;
  mime: string;
  ext: string;
  hasAudio: boolean;
  url: string;
  mode: 'direct' | 'proxy';
  quality: string;
}

export interface LockedResolveFormat {
  id: string;
  mediaType: 'video' | 'audio' | 'image';
  height: number | null;
  bitrate?: number | null;
  sizeBytes: number | null;
  ext?: string;
  quality: string;
}
