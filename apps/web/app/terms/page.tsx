import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/LegalPage";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use">
      <section>
        <h2>Your account</h2>
        <p>One account works across web, Android and iOS. You are responsible for keeping your sign-in and Vault recovery key safe.</p>
      </section>
      <section>
        <h2>Plans</h2>
        <p>
          LLUVIA Free is ₹0. LLUVIA Plus is ₹49 per month or ₹499 per year. Usage allowances (AI greetings, surprise
          pages, storage, delivery) are fair-use limits shown in your account and may be adjusted with notice. If a
          subscription ends, your personal data is not deleted.
        </p>
      </section>
      <section>
        <h2>Acceptable use</h2>
        <ul>
          <li>Only message people who would welcome it, and respect opt-outs.</li>
          <li>No harassment, impersonation, unauthorised voice cloning or unlawful content.</li>
          <li>Only upload media you have the right to use.</li>
        </ul>
      </section>
      <section>
        <h2>AI-generated content</h2>
        <p>AI suggestions are drafts. Review them before sending; you remain responsible for what you share.</p>
      </section>
    </LegalPage>
  );
}
