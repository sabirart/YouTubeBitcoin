/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
interface ImportMetaEnv { readonly VITE_DMCA_EMAIL?: string }
interface ImportMeta { readonly env: ImportMetaEnv }


interface Window {
  desktopApp?: {
    setTheme: (theme: 'dark' | 'light') => void;
    minimize: () => void;
    toggleMaximize: () => void;
    close: () => void;
    isMaximized: () => Promise<boolean>;
    onMaximizeChange: (callback: (maximized: boolean) => void) => () => void;
  };
}
