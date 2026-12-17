/// <reference types="vite/client" />
interface ImportMetaEnv { readonly VITE_DMCA_EMAIL?: string }
interface ImportMeta { readonly env: ImportMetaEnv }

interface Window { desktopApp?: { setTheme: (theme: 'dark' | 'light') => void } }
