/**
 * The Gateway key the API uses (AD-09, AD-47). A development key from the git-ignored env file
 * takes precedence, so development configuration is preserved. Otherwise the key comes from
 * Electron safeStorage through main, and main can replace or remove it without a restart.
 * Only the source is ever reported, never the value.
 */
export class GatewayCredential {
  #stored: string | undefined;
  constructor(
    private readonly development: string | undefined,
    stored?: string,
  ) {
    this.#stored = stored;
  }
  get key(): string | undefined {
    return this.development ?? this.#stored;
  }
  get source(): "development" | "secure-storage" | "none" {
    return this.development ? "development" : this.#stored ? "secure-storage" : "none";
  }
  replace(stored: string | undefined): void {
    this.#stored = stored;
  }
}
