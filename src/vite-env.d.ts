/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Build-time UI profile. Never use this prefix for secrets. */
  readonly AEROFORGE_PROFILE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
