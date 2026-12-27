/** Places on a computer where passwords and keys are kept. */
export const KEY_PLACES: readonly Readonly<{ name: string; pattern: RegExp }>[] = [
  { name: "AWS credentials", pattern: /\.aws[\\/](?:credentials|config)\b/ },
  { name: "SSH keys", pattern: /\.ssh\b|\bid_(?:rsa|ed25519)\b/ },
  { name: "saved logins", pattern: /\.netrc\b|\.npmrc\b|\.pypirc\b|\.git-credentials\b/ },
  {
    name: "the macOS keychain",
    pattern:
      /\bsecurity\s+(?:find|dump)-(?:generic|internet)?-?(?:password|keychain)\b|\.keychain(?:-db)?\b/,
  },
  {
    name: "browser passwords and cookies",
    pattern: /\bLogin Data\b|\bcookies\.sqlite\b|\bkey4\.db\b|User Data[\\/]+Default/,
  },
  {
    name: "crypto wallets",
    // "@exodus/bytes" is a package, not the wallet.
    pattern: /\bwallet\.dat\b|\.electrum\b|(?<!@)\bExodus[\\/]|\bseed phrase\b/i,
  },
  { name: "AI account logins", pattern: /\.claude[\\/]\.credentials|\.codex[\\/]auth\.json/ },
];

/** Most projects have one, so talking about it is no danger. Sending it away is. */
export const ENV_FILE = {
  name: ".env files",
  pattern: /(?<![\w.*])\.env(?!\.(?:example|sample|template))(?:\.\w+)?\b/,
};
