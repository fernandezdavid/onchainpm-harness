---
name: publish-chatgpt-plugin
description: Take a product with a remote MCP server from "it works" to "in review" in OpenAI's plugin directory (ChatGPT and Codex). Use when someone wants to list, submit, publish or resubmit a ChatGPT plugin or connector, build the plugin ZIP, prepare the reviewer account or the demo video, or fix a failed Connect, scan or review.
---

# Publish a ChatGPT plugin

The goal is approval. The package is the small part. Most of the time goes to sign-in, the review account and the demo video, so start those first.

This skill covers a plugin with one remote MCP server. A skills-only plugin needs no MCP connection, test cases or video; follow OpenAI's page for it.

## Before anything: read the current rules

OpenAI changes the portal and the rules often. Read these three pages now. Where they disagree with this skill, they win; tell the user, and correct this skill in the same week.

- Submission and field reference: https://developers.openai.com/plugins/deploy/submission
- Guidelines: https://developers.openai.com/plugins/plugin-guidelines
- Sign-in: https://developers.openai.com/plugins/build/auth

Last checked against the pages and one real submission: 2026-12-26. That submission was in review on that day, so what comes after "Submit" is from the pages, not from experience.

## Who does what

| Step | Who |
|---|---|
| Server checks, package, test runs, video, form text | Agent |
| Identity verification, passwords and codes, the policy confirmations | Person, always |
| Production change (env var, deploy), public upload, **Submit**, **Publish** | Agent only after the person says yes to that one action |

Type no password or sign-in code for the person. Put none in the package, the repository, the chat or the video.

## 1. Settle these with the person first

Ask in one message. Each one blocks a later step.

- **Publisher.** The exact legal name to show. It must be verified in OpenAI's organization settings, and the site, terms and privacy policy must name the same publisher. Verification has lead time.
- **Organization and project** that will own the plugin. The plugin list covers the whole organization, so check it for an earlier draft or submission.
- **Money.** A plugin cannot sell digital goods or subscriptions, or link to a checkout. It can say that a feature needs a plan and link to an informational page. Listing text cannot mention prices or trials.
- **Sensitive data.** Health, payment, government ID and credential data have their own limits in the guidelines.
- **Countries.** `[]` means everywhere. A list is an allowlist.
- **Where the review code will live.** See step 3.

## 2. Make the server ready

Run the live checks early. They need only `mcp.json`:

```bash
node <skill>/scripts/plugin-package.mjs live <package-dir>
```

They cover discovery metadata, PKCE, the client mode, the 401 on an unsigned call, a long OAuth `state`, the listing links and the domain token. Fix every FAIL.

Then check by hand:

- Every tool sets `readOnlyHint`, `destructiveHint` and `openWorldHint` to a true or false that matches what it does. An undo does not make a write non-destructive.
- The consent page works with a client ID and redirect you have not seen before. The portal can use one per plugin (`https://chatgpt.com/oauth/<id>/client.json`). Validate it; do not hard-code one.
- A double press on the consent button still completes the connection.

## 3. Prepare the review account

This is where submissions stall. Reviewers must get in alone, at any hour, on the first try.

- **Sign-in without an inbox.** No MFA, SMS, magic link or emailed code. If the product signs in with emailed codes, give this one address a fixed code, on the server, and send no email for it. Limit the attempts.
- **Save the code when you create it.** Secret stores such as Vercel's "Sensitive" type never show a value again. The person puts it in a password manager first, then in the env var.
- **Read the address from production**, not from a script's default. Seeding the wrong account looks like success.
- **Full access.** The account has every feature the test cases use, with no purchase.
- **Data that survives the wait.** A review can take weeks. Look for anything that expires: trials, plans, scheduled items, idle closes. Write down the date it breaks.
- **Resetting it is destructive.** A reset that deletes the user also deletes the portal's connection. After one, connect again.

If other directories use the same account, a new code must be updated in each of them.

## 4. Build the package

Copy `assets/plugin.json` and `assets/mcp.json` into the project (for example `tools/chatgpt-plugin/`), add a square icon, and fill every `<...>`.

```bash
node <skill>/scripts/plugin-package.mjs check <package-dir>
node <skill>/scripts/plugin-package.mjs build <package-dir> ~/Desktop/<name>.zip --secret-env REVIEW_EMAIL,REVIEW_CODE
```

`build` refuses open placeholders, broken limits, credentials, and an output path inside a git repository. `--secret-env` names variables whose values must not appear in the package.

Write exactly five positive and three negative cases:

- Positive cases cover each main thing the plugin does, including one full write: propose, confirm, save, undo.
- `expected_behavior` describes what the account really returns. Run the case, then write the text. Do not write it from the code.
- Negative cases are requests that sound close but must not act: another person's data, something the tools cannot do, a change that breaks a rule.
- Imported cases are read-only in the portal. A fix means a new ZIP.

## 5. Run the cases and record them

Run all eight in ChatGPT, signed in as the review account, before you record. The guidelines require the plugin to work on desktop and mobile, so run them in the phone app too. If you did not, say so; do not let the person confirm it by accident.

Then follow `references/demo-video.md`. The video is where a code or a private tab title leaks.

## 6. In the portal

Agree who holds the mouse. If an agent and a person both press a button on a consent page, the second press can break the sign-in.

1. **Upload** the ZIP under **Plugins**. Fix every metadata finding.
2. **Prove the domain.** The portal shows a token. Serve exactly that text at `/.well-known/openai-apps-challenge`. Keep it in an env var and answer 404 when it is unset. An env change needs a redeploy: redeploy the live build, so nothing else ships with it.
3. **Connect** the server as the review account. Have the code ready first, because sign-in pages expire. Check that the consent page names the right account.
4. **Scan.** Check that the tool count matches the server and that there are no findings. Fix the server and **Rescan**.
5. **Reviewer credentials.** Choose "Username and password". The fixed code is the password, and the person types it. Then **Save details**.
6. **Check the data.** Confirm that the account still holds what the cases expect.
7. **Submit.** The person reads and ticks the confirmations. Compare the age, content rights and compliance lines with the product's own terms, and flag any that you cannot confirm.

**Notes to the reviewer** hold only what gets them in and finished: how to sign in, that the account is ready, that nothing needs buying. No warnings, requests or clean-up jobs. If they change the data, you fix it.

## 7. During and after the review

- Until the decision: do not change the code, reset the account or move the server URL. One review runs at a time.
- The answer comes by email to the submitter. If it is a rejection, fix what it names, raise the version and upload again.
- After approval, the plugin is not public until someone presses **Publish plugin**.
- Then update the product's setup page from "paste a URL" to "find it in the directory".
- OpenAI scans the live server daily. Keep the review account and the domain token working for as long as the listing is live.

Record in the project: the submission date, the status, the plugin ID, the owner organization, and the date the review data expires. Never the code.

## When something breaks

| You see | Likely cause | Do |
|---|---|---|
| Connect fails before the sign-in page | The server refuses a long `state`. The portal has sent 765 characters | Accept at least 2,048. Test it with `live` |
| The sign-in page asks to start again | It expired, or the consent was pressed twice | Read the server log before you blame the code. Then cancel in the portal and connect once |
| "Wrong code" | The value in production is not the one you hold | Compare the variable's last-changed date. A new value needs a redeploy |
| The portal keeps waiting | The browser never came back to `chatgpt.com` | Cancel, close the old tab, connect again |
| Domain check fails | Token unset, not redeployed, or wrapped in HTML or JSON | `curl` the URL. It must return only the token |
| A case fails that passed before | The review data expired or was changed | Restore the data, not the case |
| The answer uses other units or tone | The recording account's ChatGPT personalization | State the unit in the first message, or turn it off |
