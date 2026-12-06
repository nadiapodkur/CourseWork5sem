/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Platform domain; forum sites are its subdomains. Defaults to `localhost`. */
  readonly VITE_BASE_DOMAIN?: string;
}
