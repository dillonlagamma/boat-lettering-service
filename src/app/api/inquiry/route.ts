import { NextResponse } from "next/server";
import { buildInquiryEmail, inquirySendError, type InquiryPayload } from "@/lib/inquiry";
import { site } from "@/lib/site";

function requestOrigin(request: Request) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? "https";
  if (host) return `${proto}://${host.split(",")[0]!.trim()}`;
  return site.url;
}

async function readJson(response: Response) {
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) return null;

  try {
    return (await response.json()) as { success?: string | boolean; message?: string };
  } catch {
    return null;
  }
}

function isSuccess(value: string | boolean | undefined) {
  return value === true || value === "true";
}

async function sendViaWeb3Forms(
  accessKey: string,
  payload: InquiryPayload,
  email: ReturnType<typeof buildInquiryEmail>,
) {
  const response = await fetch("https://api.web3forms.com/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      access_key: accessKey,
      to: email.to,
      subject: email.subject,
      from_name: `${payload.name} via ${site.name}`,
      email: payload.email,
      replyto: payload.email,
      message: email.body,
    }),
  });

  const data = await readJson(response);
  if (data) return isSuccess(data.success);
  return response.ok;
}

async function sendViaFormSubmit(
  origin: string,
  payload: InquiryPayload,
  email: ReturnType<typeof buildInquiryEmail>,
) {
  const response = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(email.to)}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Origin: origin,
      Referer: `${origin}/`,
    },
    body: JSON.stringify({
      name: payload.name,
      email: payload.email,
      phone: payload.phone ?? "",
      _replyto: payload.email,
      _subject: email.subject,
      message: email.body,
      _captcha: "false",
      _template: "box",
    }),
  });

  const data = await readJson(response);
  return isSuccess(data?.success);
}

export async function POST(request: Request) {
  try {
    let payload: InquiryPayload;
    try {
      payload = (await request.json()) as InquiryPayload;
    } catch {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    if (!payload?.name || !payload?.email || !payload?.kind) {
      return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
    }

    const email = buildInquiryEmail(payload);
    const accessKey = process.env.WEB3FORMS_ACCESS_KEY;
    const sent = accessKey
      ? await sendViaWeb3Forms(accessKey, payload, email)
      : await sendViaFormSubmit(requestOrigin(request), payload, email);

    if (!sent) {
      return NextResponse.json({ error: inquirySendError }, { status: 502 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: inquirySendError }, { status: 500 });
  }
}
