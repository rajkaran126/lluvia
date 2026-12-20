# Private Vault — internal review (Phase 9)

**Scope:** `packages/vault-crypto` (all cryptography), the Vault API (`apps/api/app/api/v1/vault.py`,
`schemas/journal.py`), and how the web and mobile apps hold the key. **This is a self-review by the team that
wrote the code, not an independent audit.** An external cryptography review is still required before LLUVIA
describes the Vault as audited.

## Design as built

| Part | Choice | Assessment |
|---|---|---|
| Content encryption | XChaCha20-Poly1305 (`@noble/ciphers`), 256-bit key, fresh random 192-bit nonce per message | Sound. Random nonces at this size don't realistically collide. |
| Binding | Associated data `lluvia-vault-v1:entry:<id>`, `…:file:<id>`, `…:wrap:<key-id>:<slot>` | Ciphertexts can't be swapped between entries, files or key slots (tested). |
| Passphrase | scrypt N=2^15, r=8, p=3 (OWASP-equivalent), 16-byte random salt, NFKC-normalised | Appropriate for phones. Weak passphrases are refused client-side. |
| Recovery code | 160 random bits, Crockford base32, HKDF-SHA256 | 160 bits needs no stretching. |
| Key hierarchy | One random Vault key wrapped twice (passphrase, recovery code); rewrapping never changes the Vault key | Lets people change the passphrase without re-encrypting entries. |
| Server knowledge | Ciphertext, nonces, wrapped keys, KDF parameters, timestamps, sizes | The server can't decrypt. It can see *when* and *how much* someone writes (metadata). |
| AI and search | The server can't read Vault entries, so they're never used by AI, search indexing, Life Replay or recaps | Enforced server-side and tested. |
| Copying out | A person can deliberately copy an excerpt out of the Vault into a memory, after an explicit "keep this outside the Vault" confirmation; AI help on that copied excerpt then follows the Journal AI rules | User-initiated only; the confirmation is required by the API (tested). |
| Export | Vault content stays encrypted in exports, with the wrapped key | Only the passphrase or recovery code opens it. |

## Findings

1. **Fixed — unchecked KDF parameters on unlock.** The client used whatever scrypt cost the stored record
   contained. A damaged or tampered record could make a device hang (huge cost) or fail obscurely. The client
   now refuses costs outside N 2^14–2^20 (power of two), r 1–16, p 1–8, memory ≤ 1 GiB, with a clear message
   (test: "damaged or tampered key-derivation settings are refused"). The server already enforced these
   bounds when a Vault is created or rewrapped.
2. **Accepted — a malicious server could serve old or substitute ciphertext.** Authenticated encryption stops
   tampering and swapping, but the server could withhold an entry or replay an older version of it. Defending
   against this needs a signed per-account log (future work); the threat model already trusts the server to
   store data faithfully.
3. **Accepted — web key in memory.** On the web, the unlocked Vault key lives in page memory until the Vault
   auto-locks or the tab closes; a compromised browser extension or XSS on the LLUVIA origin could read it. The
   new Content-Security-Policy reduces XSS risk; there is no complete defence in a browser.
4. **Accepted — metadata.** Entry dates, sizes and counts are visible to the server. Padding was considered and
   left out for now.
5. **Open — no independent review, no device testing.** Biometric unlock and secure storage on real Android/iOS
   devices haven't been tested (the mobile app hasn't run on a device yet).

## Tests that cover the Vault

`pnpm --filter @lluvia/vault-crypto test` (10 tests): base64 and recovery-code round trips, create and unlock with
either secret, wrong secrets refused, weak passphrases refused, the default scrypt cost, fresh nonces and id
binding, file encryption, slot binding, rewrap keeps the key, the ciphertext format against an independent
XChaCha20-Poly1305 call, and the parameter bounds above. API tests cover ownership, plaintext rejection, AI and
search exclusion, export and deletion.
