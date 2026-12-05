/// <reference types="vite/client" />

declare module 'virtual:photo-manifest' {
  export interface MediaItem {
    url: string;
    kind: 'image' | 'video';
    label: string;
    posterUrl?: string;
  }
  export const defaultMediaItems: MediaItem[];
  export const backgroundVideoItems: MediaItem[];
}
