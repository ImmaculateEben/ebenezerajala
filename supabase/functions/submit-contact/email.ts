// The notification email sent to the site owner when someone uses the contact form.
// Email clients ignore most modern CSS, so the layout is tables with inline styles,
// and every value that came from the visitor is escaped before it goes into the HTML.

export interface ContactEmailInput {
  name: string;
  email: string;
  subject: string;
  message: string;
  receivedAt: string; // ISO time
  siteUrl: string;
}

const C = {
  cream: "#FFF8F0",
  card: "#FFFFFF",
  line: "#F0E2D3",
  navy: "#0F2B5B",
  ink: "#151B2E",
  muted: "#596277",
  blue: "#2563EB",
  blueText: "#1D4ED8",
  ice: "#EEF4FF",
  orange: "#EA7235",
  orangeText: "#B8501C",
  peach: "#FFE8D8",
  sun: "#F2B33D",
};
const HEAD = "Outfit,'Segoe UI',Helvetica,Arial,sans-serif";
const BODY = "'DM Sans','Segoe UI',Helvetica,Arial,sans-serif";

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).map((part) => part.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  const letters = (parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "");
  return (letters || "?").toUpperCase();
}

// West Africa Time has no daylight saving, so the label is always right.
function formatReceived(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${text} WAT`;
}

function cleanSiteUrl(siteUrl: string) {
  try {
    const url = new URL(siteUrl);
    return { href: url.origin, host: url.host };
  } catch {
    return { href: "", host: "" };
  }
}

export function buildContactEmail(input: ContactEmailInput) {
  // Collapse line breaks so nothing from the form can spill into the subject header.
  const name = input.name.replace(/\s+/g, " ").trim();
  const firstName = name.split(/\s+/)[0] || name;
  const subjectText = input.subject.replace(/\s+/g, " ").trim();
  const received = formatReceived(input.receivedAt);
  const site = cleanSiteUrl(input.siteUrl);

  const subjectLine = subjectText ? `New message from ${name}: ${subjectText}` : `New message from ${name}`;
  const replySubject = `Re: ${subjectText || "Your message"}`;
  const replyHref = `mailto:${encodeURIComponent(input.email).replace(/%40/g, "@")}?subject=${encodeURIComponent(replySubject)}`;
  const inboxHref = site.href ? `${site.href}/admin` : "";

  // Short preview shown next to the subject in the inbox list; the padding stops clients
  // from filling the rest of the preview with text from further down the email.
  const preview = input.message.replace(/\s+/g, " ").trim().slice(0, 120);
  const previewPad = "&#8199;&#65279;&#847; ".repeat(40);

  const messageHtml = esc(input.message.trim()).replace(/\r\n|\r|\n/g, "<br>");

  const button = (href: string, label: string, primary: boolean) => `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn">
      <tr><td align="center" style="border-radius:999px;background:${primary ? C.blue : C.card};${primary ? "" : `border:2px solid ${C.line};`}">
        <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:${primary ? "14px 26px" : "12px 24px"};font:700 15px/1 ${HEAD};color:${primary ? "#FFFFFF" : C.navy};text-decoration:none;border-radius:999px;">${esc(label)}</a>
      </td></tr>
    </table>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${esc(subjectLine)}</title>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&amp;family=Outfit:wght@600;700;800&amp;display=swap" rel="stylesheet">
<style>
  body{margin:0;padding:0;-webkit-text-size-adjust:100%}
  a{color:${C.blueText}}
  @media (max-width:620px){
    .shell{padding:20px 10px!important}
    .pad{padding-left:22px!important;padding-right:22px!important}
    .title{font-size:22px!important}
    .actions{width:100%!important}
    .actions td.gap{display:none!important}
    .actions td.cell{display:block!important;width:100%!important;padding-bottom:10px!important}
    .btn{width:100%!important}
    .btn a{display:block!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.cream};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.cream};">${esc(preview)}${previewPad}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.cream};">
  <tr><td align="center" class="shell" style="padding:36px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">

      <tr><td style="padding:0 6px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="font:800 28px/1 ${HEAD};color:${C.navy};letter-spacing:-0.5px;">EA<span style="color:${C.orange};">.</span></td>
          <td align="right"><span style="display:inline-block;background:${C.peach};color:${C.orangeText};font:700 11px/1 ${BODY};letter-spacing:1px;text-transform:uppercase;padding:8px 12px;border-radius:999px;">New message</span></td>
        </tr></table>
      </td></tr>

      <tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:24px;overflow:hidden;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td width="62%" height="6" style="background:${C.blue};font-size:0;line-height:0;">&nbsp;</td>
          <td width="24%" height="6" style="background:${C.orange};font-size:0;line-height:0;">&nbsp;</td>
          <td width="14%" height="6" style="background:${C.sun};font-size:0;line-height:0;">&nbsp;</td>
        </tr></table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td class="pad" style="padding:30px 36px 0;">
            <p style="margin:0 0 20px;font:500 14px/1.4 ${BODY};color:${C.muted};">Someone reached out through your contact form${site.host ? ` on <a href="${esc(site.href)}" style="color:${C.muted};text-decoration:underline;">${esc(site.host)}</a>` : ""}.</p>

            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td width="48" height="48" align="center" valign="middle" style="width:48px;height:48px;border-radius:50%;background:${C.ice};color:${C.blueText};font:700 17px/48px ${HEAD};">${esc(initials(name))}</td>
              <td style="padding-left:14px;">
                <div style="font:700 18px/1.3 ${HEAD};color:${C.navy};word-break:break-word;overflow-wrap:anywhere;">${esc(name)}</div>
                <div style="font:500 15px/1.4 ${BODY};word-break:break-word;overflow-wrap:anywhere;"><a href="${esc(replyHref)}" style="color:${C.blueText};text-decoration:none;">${esc(input.email)}</a></div>
              </td>
            </tr></table>

            <h1 class="title" style="margin:26px 0 14px;font:700 24px/1.3 ${HEAD};color:${C.navy};word-break:break-word;overflow-wrap:anywhere;">${esc(subjectText || "No subject")}</h1>

            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="background:${C.cream};border-left:4px solid ${C.blue};border-radius:14px;padding:20px 22px;font:400 16px/1.7 ${BODY};color:${C.ink};word-break:break-word;overflow-wrap:anywhere;">${messageHtml}</td>
            </tr></table>

            <p style="margin:16px 0 0;font:500 13px/1.5 ${BODY};color:${C.muted};">Received ${esc(received)}</p>
          </td></tr>

          <tr><td class="pad" style="padding:26px 36px 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="actions"><tr>
              <td class="cell">${button(replyHref, `Reply to ${firstName}`, true)}</td>
              ${inboxHref ? `<td class="gap" width="10" style="width:10px;">&nbsp;</td><td class="cell">${button(inboxHref, "Open admin inbox", false)}</td>` : ""}
            </tr></table>
          </td></tr>
        </table>
      </td></tr>

      <tr><td align="center" style="padding:22px 20px 0;font:400 13px/1.6 ${BODY};color:${C.muted};">
        Hitting reply sends your answer straight to ${esc(firstName)}.<br>A copy of this message is saved in your admin inbox.
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = [
    subjectLine,
    "",
    `From: ${name} <${input.email}>`,
    `Subject: ${subjectText || "No subject"}`,
    `Received: ${received}`,
    "",
    input.message.trim(),
    "",
    "Reply to this email to answer them directly.",
    inboxHref ? `Admin inbox: ${inboxHref}` : "",
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n")
    .trim();

  return { subject: subjectLine, html, text };
}

// "Portfolio <hello@site.com>" or "hello@site.com" -> the bare address.
export function senderAddress(from: string) {
  return (from.match(/<([^>]+)>/)?.[1] || from).trim();
}

// Display name for the From header: no characters that could break the header.
export function senderName(name: string) {
  return name.replace(/[\r\n<>"\\]/g, "").trim().slice(0, 80);
}
