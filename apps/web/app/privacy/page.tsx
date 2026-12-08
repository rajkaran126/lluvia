import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/LegalPage";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy">
      <section>
        <h2>What we store</h2>
        <ul>
          <li>Your account details: email, display name, language and timezone.</li>
          <li>The people, occasions, entries and creations you choose to add.</li>
          <li>Device records so you can see and sign out of your sessions.</li>
        </ul>
      </section>
      <section>
        <h2>How your journal is protected</h2>
        <p>
          Standard journal entries are private to your account. Access is enforced by row-level security in our
          database, data is encrypted in transit (TLS) and at rest by our infrastructure provider. This is
          server-side protection: it is <strong>not</strong> end-to-end encryption.
        </p>
        <p className="mt-3">
          Private Vault entries are encrypted on your device before upload, using a key that only your passphrase
          or recovery code can open. Our servers store the ciphertext and cannot decrypt it. They can still see
          basic details needed to sync: each Vault entry&apos;s date, type, favourite and pin flags, and file sizes.
          If you forget your passphrase and lose your recovery code, Vault content cannot be recovered by anyone,
          including us.
        </p>
      </section>
      <section>
        <h2>AI processing</h2>
        <ul>
          <li>Journal AI is off by default and only processes entries you explicitly select.</li>
          <li>Vault content is never processed on our servers; you may choose to send a selected, locally decrypted excerpt after a clear warning.</li>
          <li>Your diary is never used for advertising, unrelated profiling, or to train AI models.</li>
          <li>No AI features are live yet. Before any launches, we will name each AI sub-processor and the data it receives.</li>
        </ul>
      </section>
      <section>
        <h2>Contacts and messages</h2>
        <p>
          Importing a contact does not mean that person agreed to receive automated messages. Automated delivery
          requires the recipient&apos;s consent and an official provider channel, and recipients can opt out.
        </p>
      </section>
      <section>
        <h2>Your controls</h2>
        <ul>
          <li>Delete your account at any time, on any plan, from Settings.</li>
          <li>Revoke devices from Settings.</li>
          <li>Choose whether journal previews are hidden and whether Journal AI is allowed (off by default).</li>
          <li>Export your diary (Markdown and JSON, with or without photos and voice notes) or all your data from
            Settings, on every plan. Vault entries stay encrypted inside the export.</li>
          <li>On the phone app, you can lock My Journal with Face ID, fingerprint or your passcode.</li>
        </ul>
      </section>
      <section>
        <h2>No advertising</h2>
        <p>LLUVIA shows no ads and does not sell or share personal data for advertising.</p>
      </section>
    </LegalPage>
  );
}
