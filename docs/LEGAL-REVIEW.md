# Legal review checklist

`content/legal/terms.md`, `privacy.md` and `community-rules.md` are **drafts**
written by engineering. They describe what the code actually does, which is the
right starting point, but they are not legal advice. A lawyer qualified in
Nigeria must review and sign them off before the pilot opens to students.

## What the lawyer must confirm

1. **Operator identity.** The legal name, registered address and contact of the
   entity operating Konnekt, and whether each university is a joint controller
   or an independent controller for verification data.
2. **NDPA 2023 compliance.** Lawful bases per purpose, the privacy notice's
   required contents, the data-protection officer or contact, and whether the
   processing is a "major importance" activity requiring a DPIA.
3. **Registration.** Whether the operator must register with the Nigeria Data
   Protection Commission as a data controller of major importance, and the
   filing that follows.
4. **Cross-border transfers.** Neon, Vercel, Cloudinary, Resend, Upstash,
   Cloudflare and Sentry may process outside Nigeria. Confirm the transfer
   mechanism and whether the current sub-processor list is adequate.
5. **Age and capacity.** The minimum age (the product is aimed at university
   students, so 18+ is the safe default), and how a minor's account would be
   handled if one appears.
6. **Student verification.** Whether holding a matric number and an ID image is
   proportionate, how long the image may be kept, and the consent wording for
   vouching.
7. **Content and moderation.** The community rules, the notice-and-action
   process, the appeal route and the takedown obligations that apply.
8. **Consumer terms.** Liability limits, governing law and forum, termination,
   and the fact that the service is free with no paid tier.
9. **Security incident duties.** The breach-notification window and the
   published security contact (`SECURITY_CONTACT_EMAIL` in `security.txt`).
10. **Retention.** Confirm `docs/RETENTION.md`, especially the rows it marks as
    not automated, and the 30-day deletion grace period.

## What engineering has already done

- Privacy policy names the actual sub-processors and the data categories, and
  matches the schema (no phone number, location, contacts or ad identifiers).
- Consent is recorded per university with the policy version and timestamp.
- A policy version bump asks every affected student to accept once, and the
  acceptance is audited. See `src/lib/services/policy.ts`.
- ID images are deleted on decision; the audit log carries ids and counts only.
- A retention schedule exists for the automated rows, with gaps named honestly.

## Before launch

- [ ] Lawyer sign-off recorded with a date and a document version.
- [ ] Entity name and address appear in the terms and the privacy policy.
- [ ] DPO or privacy contact published and monitored.
- [ ] Sub-processor list matches the dashboards.
- [ ] Policy version set in Admin → University settings to the signed version.
- [ ] `SECURITY_CONTACT_EMAIL` set to a monitored inbox.
