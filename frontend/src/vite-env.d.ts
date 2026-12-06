/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GALENE_URL: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
