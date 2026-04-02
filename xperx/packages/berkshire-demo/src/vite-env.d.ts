/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_XPERX_BASE_URL?: string;
  readonly VITE_XPERX_PUBLISHABLE_KEY?: string;
  readonly VITE_XPERX_PERK_ID?: string;
  readonly VITE_XPERX_METADATA?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
